// Everything the app asks the PC before and after a stream: HTTP requests, the same with TLS and our own certificate, the
// calculations for pairing with a PIN, and single packets to find and to wake the PC. The script (web/host.js) knows what
// the requests mean and what to do with the answers.
#include <string.h>
#include <mbedtls/aes.h>
#include <mbedtls/pem.h>
#include <mbedtls/pk.h>
#include <mbedtls/sha256.h>
#include <mbedtls/ssl.h>
#include <mbedtls/x509_crt.h>
#include "net.h"

IMPORT(random) void random_bytes(void* out, int length);

enum { TEXT = 8 << 20, WORK = 16384 };
EXPORT uint8_t text[TEXT];  // the request, then the answer
EXPORT uint8_t work[WORK];  // input and result of all other functions

static mbedtls_pk_context key;           // ours
static mbedtls_x509_crt own, partner;    // our certificate, and the one of the PC from the pairing
static mbedtls_ssl_config config;
static int haveIdentity, havePartner;
EXPORT int lastError;  // of mbed TLS or of the TV, for the log

static int rng(void* unused, unsigned char* out, size_t length) { return (void)unused, random_bytes(out, (int)length), 0; }
static int fail(int error, int answer) { return lastError = error, answer; }

// ---- who we are ----

// Takes our certificate and key (PEM, each with a zero at its end, one behind the other in work)
EXPORT int identity_set(int certificateLength, int keyLength) {
  haveIdentity = 0;
  mbedtls_pk_free(&key), mbedtls_x509_crt_free(&own);
  mbedtls_pk_init(&key), mbedtls_x509_crt_init(&own);
  int r = mbedtls_x509_crt_parse(&own, work, (size_t)certificateLength);
  if (!r) r = mbedtls_pk_parse_key(&key, work + certificateLength, (size_t)keyLength, 0, 0, rng, 0);
  if (!r) r = mbedtls_pk_check_pair(&own.pk, &key, rng, 0);
  if (r) return fail(r, -1);
  haveIdentity = 1;
  return 0;
}

// Makes a new key and a certificate for it. Returns the length of the certificate; the key follows behind it in work.
EXPORT int identity_new(void) {
  mbedtls_x509write_cert c;
  unsigned char serial[16];
  mbedtls_pk_free(&key);
  mbedtls_pk_init(&key);
  int r = mbedtls_pk_setup(&key, mbedtls_pk_info_from_type(MBEDTLS_PK_ECKEY));
  if (!r) r = mbedtls_ecp_gen_key(MBEDTLS_ECP_DP_SECP256R1, mbedtls_pk_ec(key), rng, 0);
  if (r) return fail(r, -1);
  random_bytes(serial, sizeof serial);
  serial[0] = (serial[0] & 0x7f) | 1;
  mbedtls_x509write_crt_init(&c);
  mbedtls_x509write_crt_set_version(&c, MBEDTLS_X509_CRT_VERSION_3);
  mbedtls_x509write_crt_set_md_alg(&c, MBEDTLS_MD_SHA256);
  mbedtls_x509write_crt_set_subject_key(&c, &key);
  mbedtls_x509write_crt_set_issuer_key(&c, &key);
  r = mbedtls_x509write_crt_set_serial_raw(&c, serial, sizeof serial);
  if (!r) r = mbedtls_x509write_crt_set_subject_name(&c, "CN=Slipstream");
  if (!r) r = mbedtls_x509write_crt_set_issuer_name(&c, "CN=Slipstream");
  if (!r) r = mbedtls_x509write_crt_set_validity(&c, "20200101000000", "20500101000000");
  if (!r) r = mbedtls_x509write_crt_pem(&c, work, 8192, rng, 0);
  mbedtls_x509write_crt_free(&c);
  if (r) return fail(r, -1);
  const int length = (int)strlen((char*)work) + 1;
  r = mbedtls_pk_write_key_pem(&key, work + length, 4096);
  if (r) return fail(r, -1);
  r = identity_set(length, (int)strlen((char*)work + length) + 1);
  return r < 0 ? r : length;
}

// The certificate of the PC (PEM with a zero at its end in work). Only a PC that shows exactly this one is the right PC.
EXPORT int partner_set(int length) {
  havePartner = 0;
  mbedtls_x509_crt_free(&partner);
  mbedtls_x509_crt_init(&partner);
  const int r = mbedtls_x509_crt_parse(&partner, work, (size_t)length);
  if (r) return fail(r, -1);
  havePartner = 1;
  return 0;
}

// ---- requests ----

static double deadline;
static int left(void) {
  const double ms = deadline - now_ms();
  return ms > 0 ? (int)ms + 1 : 0;
}
static int tls_send(void* fd, const unsigned char* data, size_t length) {
  const int n = net_send_all(*(int*)fd, data, (int)length, left());
  return n < 0 ? MBEDTLS_ERR_SSL_INTERNAL_ERROR : n;
}
static int tls_recv(void* fd, unsigned char* data, size_t length) {
  const int n = net_read(*(int*)fd, data, (int)length, left());
  return n == -3 ? MBEDTLS_ERR_SSL_TIMEOUT : n < 0 ? MBEDTLS_ERR_SSL_INTERNAL_ERROR : n;
}

// How much of the answer in text[0..n] is still missing? 0 = nothing. Negative = nobody knows, because the head isn't complete
// or names no length: then the answer ends with the connection
static int missing(int n) {
  int body = 0;
  long long length = -1;
  for (int i = 0; i + 3 < n && !body; i++) {
    if (text[i] == '\r' && text[i + 1] == '\n' && text[i + 2] == '\r' && text[i + 3] == '\n') body = i + 4;
    static const char name[] = "\r\ncontent-length:";
    int k = 0;
    while (name[k] && i + k < n && (text[i + k] | (name[k] >= 'a' ? 32 : 0)) == (uint8_t)name[k]) k++;
    if (!name[k]) {
      length = 0;
      for (k += i; k < n && (text[k] == ' ' || (text[k] >= '0' && text[k] <= '9')); k++)
        if (text[k] != ' ' && length <= TEXT) length = length * 10 + text[k] - '0';
    }
  }
  if (!body || length < 0) return -1;
  return body + length > n ? (int)(body + length - n) : 0;
}

// Sends text[0..length] to the PC and puts its answer there. Returns its length, or -1 no socket, -2 refused, -3 no answer in
// time, -4 broken off or too long, -5 no agreement on TLS, -6 another PC than the paired one, -7 the PC doesn't know us (TLS)
//
// With `goodbye` it says right behind its request that nothing more follows. Sunshine answers all HTTPS requests in one thread,
// and at the end of each it waits for exactly this word, without any limit: if the TV puts the app to sleep before that, the PC
// is deaf for everybody until the app wakes up. With the word on its way already, nothing can hold it up.
EXPORT int request(uint32_t ip, int port, int secure, int length, int timeoutMs, int connectMs, int goodbye) {
  deadline = now_ms() + timeoutMs;
  if (secure && (!haveIdentity || !havePartner)) return -5;
  int fd = net_tcp(ip, port, connectMs);
  if (fd < 0) return fail(netError, fd);
  lastError = 0;
  int n = 0, r, result = -4;
  if (!secure) {
    if (net_send_all(fd, text, length, left()) < 0) goto end;
    while (n < TEXT && (r = net_read(fd, text + n, TEXT - n, left())) != 0) {
      if (r < 0) {
        result = r == -3 ? -3 : -4;
        goto end;
      }
      n += r;
      if (!missing(n)) break;
    }
    result = n && missing(n) <= 0 ? n : -4;
    goto end;
  }
  static mbedtls_ssl_context ssl;
  static int ready;
  if (!ready) {
    mbedtls_ssl_config_init(&config);
    r = mbedtls_ssl_config_defaults(&config, MBEDTLS_SSL_IS_CLIENT, MBEDTLS_SSL_TRANSPORT_STREAM, MBEDTLS_SSL_PRESET_DEFAULT);
    if (r) {
      result = fail(r, -5);
      goto end;
    }
    mbedtls_ssl_conf_rng(&config, rng, 0);
    mbedtls_ssl_conf_authmode(&config, MBEDTLS_SSL_VERIFY_NONE);  // compared below with the one from the pairing
    ready = 1;
  }
  mbedtls_ssl_conf_own_cert(&config, 0, 0);
  r = mbedtls_ssl_conf_own_cert(&config, &own, &key);
  mbedtls_ssl_init(&ssl);
  if (!r) r = mbedtls_ssl_setup(&ssl, &config);
  if (!r) {
    mbedtls_ssl_set_bio(&ssl, &fd, tls_send, tls_recv, 0);
    r = mbedtls_ssl_handshake(&ssl);
  }
  if (r) {
    result = fail(r, r == MBEDTLS_ERR_SSL_TIMEOUT ? -3 : r == MBEDTLS_ERR_SSL_FATAL_ALERT_MESSAGE ? -7 : -5);
    goto close;
  }
  const mbedtls_x509_crt* shown = mbedtls_ssl_get_peer_cert(&ssl);
  if (!shown || shown->raw.len != partner.raw.len || memcmp(shown->raw.p, partner.raw.p, partner.raw.len)) {
    result = -6;
    goto close;
  }
  for (int done = 0; done < length; done += r) {
    r = mbedtls_ssl_write(&ssl, text + done, (size_t)(length - done));
    if (r <= 0) {
      fail(r, 0);
      goto close;
    }
  }
  if (goodbye) mbedtls_ssl_close_notify(&ssl);
  while (n < TEXT && (r = mbedtls_ssl_read(&ssl, text + n, (size_t)(TEXT - n))) != 0) {
    if (r == MBEDTLS_ERR_SSL_PEER_CLOSE_NOTIFY) break;
    if (r < 0) {
      if (n && r != MBEDTLS_ERR_SSL_TIMEOUT) break;  // some hosts just hang up after the answer
      result = fail(r, r == MBEDTLS_ERR_SSL_TIMEOUT ? -3 : r == MBEDTLS_ERR_SSL_FATAL_ALERT_MESSAGE ? -7 : -4);
      goto close;
    }
    n += r;
    if (!missing(n)) break;
  }
  result = n && missing(n) <= 0 ? n : -4;
close:
  mbedtls_ssl_free(&ssl);
end:
  net_close(fd);
  return result;
}

// ---- calculations for the pairing. Input and result in work ----

EXPORT void hash(int length) {
  uint8_t out[32];
  mbedtls_sha256(work, (size_t)length, out, 0);
  memcpy(work, out, 32);
}

// Key in work[0..16], data behind it
EXPORT void cipher(int encrypt, int length) {
  mbedtls_aes_context aes;
  mbedtls_aes_init(&aes);
  if (encrypt) mbedtls_aes_setkey_enc(&aes, work, 128);
  else mbedtls_aes_setkey_dec(&aes, work, 128);
  for (int i = 16; i + 16 <= 16 + length; i += 16)
    mbedtls_aes_crypt_ecb(&aes, encrypt ? MBEDTLS_AES_ENCRYPT : MBEDTLS_AES_DECRYPT, work + i, work + i);
  mbedtls_aes_free(&aes);
}

// Our signature for work[0..length]. Returns its length
EXPORT int sign(int length) {
  uint8_t digest[32];
  size_t n = 0;
  mbedtls_sha256(work, (size_t)length, digest, 0);
  const int r = mbedtls_pk_sign(&key, MBEDTLS_MD_SHA256, digest, 32, work, MBEDTLS_PK_SIGNATURE_MAX_SIZE, &n, rng, 0);
  return r ? fail(r, -1) : (int)n;
}

// Is work[length..length+signature] the signature of the PC for work[0..length]? 0 = yes
EXPORT int verify(int length, int signature) {
  uint8_t digest[32];
  mbedtls_sha256(work, (size_t)length, digest, 0);
  const int r = mbedtls_pk_verify(&partner.pk, MBEDTLS_MD_SHA256, digest, 32, work + length, (size_t)signature);
  return r ? fail(r, -1) : 0;
}

// The signature inside a certificate (0 = ours, 1 = the one of the PC). Returns its length
EXPORT int signature_of(int which) {
  const mbedtls_x509_buf* s = which ? &partner.MBEDTLS_PRIVATE(sig) : &own.MBEDTLS_PRIVATE(sig);
  if (s->len > WORK) return -1;
  memcpy(work, s->p, s->len);
  return (int)s->len;
}

// ---- waking the PC ----

// Sends work[0..length] to an address, also to one that means "all"
EXPORT int packet(uint32_t ip, int port, int length) {
  const int fd = net_udp(0), one = 1;
  if (fd < 0) return -1;
  net_set(fd, 1, 6, &one, 4);
  const int r = net_put(fd, ip, port, work, length);
  net_close(fd);
  return r < 0 ? -1 : 0;
}
