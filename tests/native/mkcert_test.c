// Checks the pairing certificate that libgamestream/mkcert.c makes at the first start of the app (MakeCert() in
// wasm/http.cpp hands it to the front end as PEM text, which stores it): a self-signed X.509 v3 certificate with serial
// number 0, valid for 10 years from now, subject and issuer "CN=NVIDIA GameStream Client", no extensions, signed with
// SHA-256 by its own 2048-bit RSA key with the exponent 65537, in the PEM forms that MakeCert() writes and LoadCert()
// reads. Moonlight Plus 2.3.9 cleaned up the generation after upstream 87608c1 of moonlight-embedded without changing
// what it makes: the PKCS#12 bundle that nothing used is gone, and a step that fails no longer stops the module
// (abort()) or hands on a half-made certificate: mkcert_generate() returns neither a certificate nor a key, and frees
// what it made. Each step of the generation fails once through a stand-in for its OpenSSL function; the leak check of
// LeakSanitizer runs right after each failure.
// Build with: -lcrypto

// RSA_generate_key(), which mkcert.c keeps for the same key as before (deprecated since OpenSSL 0.9.8, still in 1.1.1
// and 3.x), and EVP_PKEY_get0_RSA() (deprecated since 3.0) are still there
#define OPENSSL_SUPPRESS_DEPRECATED

#include "test_support_c.h"

#include <openssl/bio.h>
#include <openssl/bn.h>
#include <openssl/crypto.h>
#include <openssl/evp.h>
#include <openssl/objects.h>
#include <openssl/pem.h>
#include <openssl/rsa.h>
#include <openssl/x509.h>
#include <openssl/x509v3.h>

#include <string.h>
#include <time.h>
#if defined(__SANITIZE_ADDRESS__)
#include <sanitizer/lsan_interface.h>
#endif

// ---- The stand-ins: the step named by failingStep fails once, every other call goes to OpenSSL ----

enum step {
  STEP_NONE,
  STEP_EVP_PKEY_NEW,
  STEP_X509_NEW,
  STEP_RSA_GENERATE_KEY,
  STEP_EVP_PKEY_ASSIGN_RSA,
  STEP_X509_SET_VERSION,
  STEP_ASN1_INTEGER_SET,
  STEP_X509_GMTIME_ADJ,
  STEP_X509_SET_PUBKEY,
  STEP_X509_NAME_ADD_ENTRY_BY_TXT,
  STEP_X509_SET_ISSUER_NAME,
  STEP_X509_SIGN,
  STEP_COUNT
};

static const char* const stepNames[STEP_COUNT] = {
  "none", "EVP_PKEY_new", "X509_new", "RSA_generate_key", "EVP_PKEY_assign_RSA", "X509_set_version",
  "ASN1_INTEGER_set", "X509_gmtime_adj", "X509_set_pubkey", "X509_NAME_add_entry_by_txt", "X509_set_issuer_name",
  "X509_sign",
};

static enum step failingStep = STEP_NONE;
static bool stepFailed;

static bool failsNow(enum step step) {
  if (step != failingStep || stepFailed) {
    return false;
  }
  stepFailed = true;
  return true;
}

#define EVP_PKEY_new() (failsNow(STEP_EVP_PKEY_NEW) ? NULL : EVP_PKEY_new())
#define X509_new() (failsNow(STEP_X509_NEW) ? NULL : X509_new())
#define RSA_generate_key(bits, e, callback, argument) \
  (failsNow(STEP_RSA_GENERATE_KEY) ? NULL : RSA_generate_key(bits, e, callback, argument))
#undef EVP_PKEY_assign_RSA
#define EVP_PKEY_assign_RSA(pkey, rsa) \
  (failsNow(STEP_EVP_PKEY_ASSIGN_RSA) ? 0 : EVP_PKEY_assign((pkey), EVP_PKEY_RSA, (rsa)))
#define X509_set_version(x, version) (failsNow(STEP_X509_SET_VERSION) ? 0 : X509_set_version(x, version))
#define ASN1_INTEGER_set(a, v) (failsNow(STEP_ASN1_INTEGER_SET) ? 0 : ASN1_INTEGER_set(a, v))
#define X509_gmtime_adj(s, adj) (failsNow(STEP_X509_GMTIME_ADJ) ? NULL : X509_gmtime_adj(s, adj))
#define X509_set_pubkey(x, pkey) (failsNow(STEP_X509_SET_PUBKEY) ? 0 : X509_set_pubkey(x, pkey))
#define X509_NAME_add_entry_by_txt(name, field, type, bytes, len, loc, set) \
  (failsNow(STEP_X509_NAME_ADD_ENTRY_BY_TXT) ? 0 : X509_NAME_add_entry_by_txt(name, field, type, bytes, len, loc, set))
#define X509_set_issuer_name(x, name) (failsNow(STEP_X509_SET_ISSUER_NAME) ? 0 : X509_set_issuer_name(x, name))
#define X509_sign(x, pkey, md) (failsNow(STEP_X509_SIGN) ? 0 : X509_sign(x, pkey, md))

#include "../../libgamestream/mkcert.c"

#undef EVP_PKEY_new
#undef X509_new
#undef RSA_generate_key
#undef EVP_PKEY_assign_RSA
#undef X509_set_version
#undef ASN1_INTEGER_set
#undef X509_gmtime_adj
#undef X509_set_pubkey
#undef X509_NAME_add_entry_by_txt
#undef X509_set_issuer_name
#undef X509_sign

// Whether LeakSanitizer finds memory that nothing points to any more (false without the address sanitizer)
static bool leaksFound(void) {
#if defined(__SANITIZE_ADDRESS__)
  return __lsan_do_recoverable_leak_check() != 0;
#else
  return false;
#endif
}

// The text that a memory BIO holds, as MakeCert() takes it into a string
static char* bioText(BIO* bio) {
  BUF_MEM* mem = NULL;
  BIO_get_mem_ptr(bio, &mem);
  char* text = (char*)malloc(mem->length + 1);
  memcpy(text, mem->data, mem->length);
  text[mem->length] = '\0';
  return text;
}

// ---- The certificate and the key ----

static void TheCertificateKeepsItsRules(void) {
  failingStep = STEP_NONE;
  const time_t before = time(NULL);
  CERT_KEY_PAIR pair = mkcert_generate();
  CHECK(pair.x509 != NULL);
  CHECK(pair.pkey != NULL);
  if (pair.x509 == NULL || pair.pkey == NULL) {
    mkcert_free(pair);
    return;
  }

  // A 2048-bit RSA key with the exponent 65537 (RSA_F4)
  CHECK_EQ_INT(EVP_PKEY_base_id(pair.pkey), EVP_PKEY_RSA);
  CHECK_EQ_INT(EVP_PKEY_bits(pair.pkey), 2048);
  const BIGNUM* e = NULL;
  RSA_get0_key(EVP_PKEY_get0_RSA(pair.pkey), NULL, &e, NULL);
  CHECK(e != NULL && BN_get_word(e) == 65537);

  // X.509 v3 (version field 2), serial number 0, no extensions
  CHECK_EQ_INT(X509_get_version(pair.x509), 2);
  CHECK_EQ_INT(ASN1_INTEGER_get(X509_get_serialNumber(pair.x509)), 0);
  CHECK_EQ_INT(X509_get_ext_count(pair.x509), 0);

  // Subject and issuer: only the common name "NVIDIA GameStream Client"
  X509_NAME* subject = X509_get_subject_name(pair.x509);
  char commonName[64] = { 0 };
  CHECK_EQ_INT(X509_NAME_entry_count(subject), 1);
  CHECK(X509_NAME_get_text_by_NID(subject, NID_commonName, commonName, sizeof(commonName)) > 0);
  CHECK(strcmp(commonName, "NVIDIA GameStream Client") == 0);
  CHECK_EQ_INT(X509_NAME_cmp(subject, X509_get_issuer_name(pair.x509)), 0);

  // Valid from now for 10 years of 365 days. mkcert_generate() sets the two times with two calls of X509_gmtime_adj(),
  // each of which reads the clock, so a new second can begin between them
  int days = -1;
  int seconds = -1;
  CHECK(ASN1_TIME_diff(&days, &seconds, X509_get0_notBefore(pair.x509), X509_get0_notAfter(pair.x509)) == 1);
  CHECK_EQ_INT(days, 3650);
  CHECK(seconds == 0 || seconds == 1);
  ASN1_TIME* start = ASN1_TIME_set(NULL, before);
  CHECK(ASN1_TIME_diff(&days, &seconds, start, X509_get0_notBefore(pair.x509)) == 1);
  CHECK(days == 0 && seconds >= 0 && seconds <= 60);
  ASN1_TIME_free(start);

  // Self-signed with SHA-256 by its own key
  CHECK_EQ_INT(X509_get_signature_nid(pair.x509), NID_sha256WithRSAEncryption);
  CHECK_EQ_INT(X509_verify(pair.x509, pair.pkey), 1);
  CHECK_EQ_INT(X509_check_private_key(pair.x509, pair.pkey), 1);

  mkcert_free(pair);
  CHECK(!leaksFound());
}

// The PEM text of MakeCert() (PEM_write_bio_X509(), PEM_write_bio_PrivateKey()), which LoadCert() reads back
static void ThePemTextReadsBackAsLoadCertReadsIt(void) {
  failingStep = STEP_NONE;
  CERT_KEY_PAIR pair = mkcert_generate();
  CHECK(pair.x509 != NULL && pair.pkey != NULL);
  if (pair.x509 == NULL || pair.pkey == NULL) {
    mkcert_free(pair);
    return;
  }
  BIO* certBio = BIO_new(BIO_s_mem());
  BIO* keyBio = BIO_new(BIO_s_mem());
  CHECK_EQ_INT(PEM_write_bio_X509(certBio, pair.x509), 1);
  CHECK_EQ_INT(PEM_write_bio_PrivateKey(keyBio, pair.pkey, NULL, NULL, 0, NULL, NULL), 1);
  char* certText = bioText(certBio);
  char* keyText = bioText(keyBio);
  BIO_free(certBio);
  BIO_free(keyBio);
  CHECK(strncmp(certText, "-----BEGIN CERTIFICATE-----\n", 28) == 0);
  CHECK(strncmp(keyText, "-----BEGIN PRIVATE KEY-----\n", 28) == 0);

  BIO* readBio = BIO_new_mem_buf(certText, -1);
  X509* readCert = PEM_read_bio_X509(readBio, NULL, NULL, NULL);
  BIO_free_all(readBio);
  readBio = BIO_new_mem_buf(keyText, -1);
  EVP_PKEY* readKey = PEM_read_bio_PrivateKey(readBio, NULL, NULL, NULL);
  BIO_free_all(readBio);
  // The certificate read back is the one made, and the key read back is its key (as with OpenSSL 1.1.1 of the app)
  CHECK(readCert != NULL && X509_cmp(readCert, pair.x509) == 0);
  CHECK(readKey != NULL && readCert != NULL && X509_check_private_key(readCert, readKey) == 1);

  X509_free(readCert);
  EVP_PKEY_free(readKey);
  free(certText);
  free(keyText);
  mkcert_free(pair);
  CHECK(!leaksFound());
}

// Each step that fails ends the generation without a certificate and without a key, and frees what it made. The steps
// after the key come first: before 2.3.9 a failed key stopped the module with abort().
static void AFailedStepReturnsNeitherAndFreesWhatItMade(void) {
  const enum step order[] = {
    STEP_X509_SIGN, STEP_X509_SET_ISSUER_NAME, STEP_X509_NAME_ADD_ENTRY_BY_TXT, STEP_X509_SET_PUBKEY,
    STEP_X509_GMTIME_ADJ, STEP_ASN1_INTEGER_SET, STEP_X509_SET_VERSION, STEP_X509_NEW, STEP_EVP_PKEY_ASSIGN_RSA,
    STEP_RSA_GENERATE_KEY, STEP_EVP_PKEY_NEW,
  };
  for (size_t i = 0; i < sizeof(order) / sizeof(order[0]); i++) {
    failingStep = order[i];
    stepFailed = false;
    CERT_KEY_PAIR pair = mkcert_generate();
    const bool returnedNeither = pair.x509 == NULL && pair.pkey == NULL;
    mkcert_free(pair);
    const bool leaked = leaksFound();
    if (!stepFailed || !returnedNeither || leaked) {
      printf("  # with a failure of %s:\n", stepNames[order[i]]);
    }
    CHECK(stepFailed);
    CHECK(returnedNeither);
    CHECK(!leaked);
    // (the lines so far stay when a later step stops the test with abort(), as the code before 2.3.9 did)
    fflush(stdout);
  }
  failingStep = STEP_NONE;
  stepFailed = false;
}

int main(void) {
  RUN_TEST("the certificate: RSA 2048 with e 65537, v3, serial 0, 10 years, the common name, no extensions, SHA-256",
           TheCertificateKeepsItsRules);
  RUN_TEST("the PEM text of the certificate and the key reads back", ThePemTextReadsBackAsLoadCertReadsIt);
  RUN_TEST("a failed step returns no certificate and no key and frees what it made (upstream 87608c1)",
           AFailedStepReturnsNeitherAndFreesWhatItMade);
  return test_summary();
}
