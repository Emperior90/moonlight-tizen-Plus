// Calculations in GF(256) for the repair packets (Reed-Solomon), with 128-bit vectors where the compiler has them.
// The field is the one of Moonlight and Sunshine: polynomial 0x11d, generator 2.
#pragma once
#include <stdint.h>
#ifdef __wasm_simd128__
#include <wasm_simd128.h>
#endif

typedef uint8_t u8;
typedef uint16_t u16;
typedef uint32_t u32;
typedef uint64_t u64;

static u8 gf_exp[512], gf_log[256];
// For every factor c the products c*0..c*15 and c*0..c*240: a product is then two table lookups and one XOR
static u8 gf_low[256][16] __attribute__((aligned(16))), gf_high[256][16] __attribute__((aligned(16)));

static inline u8 gf_mul(u8 a, u8 b) { return a && b ? gf_exp[gf_log[a] + gf_log[b]] : 0; }
static inline u8 gf_inv(u8 a) { return gf_exp[255 - gf_log[a]]; }

static void gf_init(void) {
  if (gf_exp[0]) return;
  int x = 1;
  for (int i = 0; i < 255; i++) {
    gf_exp[i] = gf_exp[i + 255] = (u8)x;
    gf_log[x] = (u8)i;
    x <<= 1;
    if (x & 256) x ^= 0x11d;
  }
  for (int c = 0; c < 256; c++)
    for (int k = 0; k < 16; k++) {
      gf_low[c][k] = gf_mul((u8)c, (u8)k);
      gf_high[c][k] = gf_mul((u8)c, (u8)(k << 4));
    }
}

// d ^= c * s, over n bytes
static inline void gf_addmul(u8* restrict d, const u8* restrict s, u8 c, u32 n) {
  if (!c) return;
  u32 i = 0;
#ifdef __wasm_simd128__
  if (c == 1) {
    for (; i + 16 <= n; i += 16) wasm_v128_store(d + i, wasm_v128_xor(wasm_v128_load(d + i), wasm_v128_load(s + i)));
  } else {
    const v128_t low = wasm_v128_load(gf_low[c]), high = wasm_v128_load(gf_high[c]), mask = wasm_i8x16_splat(15);
    for (; i + 16 <= n; i += 16) {
      const v128_t v = wasm_v128_load(s + i);
      const v128_t r = wasm_v128_xor(wasm_i8x16_swizzle(low, wasm_v128_and(v, mask)),
                                     wasm_i8x16_swizzle(high, wasm_u8x16_shr(v, 4)));
      wasm_v128_store(d + i, wasm_v128_xor(wasm_v128_load(d + i), r));
    }
  }
#endif
  for (; i < n; i++) d[i] ^= gf_low[c][s[i] & 15] ^ gf_high[c][s[i] >> 4];
}

// The matrix a (n x n) turned round, in place in the right half of the n x 2n work space m. Returns 0 if that is impossible.
static int gf_invert(u8* m, int n, int stride) {
  for (int i = 0; i < n; i++) {
    int q = i;
    while (q < n && !m[q * stride + i]) q++;
    if (q == n) return 0;
    if (q != i)
      for (int j = 0; j < 2 * n; j++) {
        const u8 t = m[i * stride + j];
        m[i * stride + j] = m[q * stride + j];
        m[q * stride + j] = t;
      }
    const u8 v = gf_inv(m[i * stride + i]);
    for (int j = 0; j < 2 * n; j++) m[i * stride + j] = gf_mul(m[i * stride + j], v);
    for (int r = 0; r < n; r++) {
      const u8 f = m[r * stride + i];
      if (r != i && f)
        for (int j = 0; j < 2 * n; j++) m[r * stride + j] ^= gf_mul(f, m[i * stride + j]);
    }
  }
  return 1;
}
