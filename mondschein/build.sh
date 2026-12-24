#!/bin/bash
# Builds the modules of the app into web/. Needs clang and wasm-ld with the WebAssembly target (CLANG=... to choose one).
# The picture module comes twice: with vector instructions, and without for an older TV.
set -e
cd "$(dirname "$0")"
CLANG=${CLANG:-clang}
MBEDTLS=${MBEDTLS:-lib/mbedtls}
ENET=${ENET:-../moonlight-common-c/enet}
OPUS=${OPUS:-../opus}
base=(--target=wasm32 -O3 -matomics -mbulk-memory -msign-ext -mmutable-globals -nostdlib -ffreestanding -fvisibility=hidden
  -ffunction-sections -fdata-sections -Wl,--gc-sections -Wl,--no-entry -Wl,--export-dynamic -Wl,--strip-all -Wl,--import-memory -Wl,--shared-memory)

# module <name> <memory in MB> <stack in KB> <flags and sources>
module() {
  local bytes=$(($2 << 20))
  "$CLANG" "${base[@]}" -Wl,-z,stack-size=$(($3 << 10)) -Wl,--initial-memory=$bytes -Wl,--max-memory=$bytes -o "web/$1.wasm" "${@:4}"
}
video() { module "$1" 48 64 -Wall -Wextra "${@:2}" core/video.c; }

video video -msimd128
video video-plain
module audio 2 256 -w -isystem core/libc -DOPUS_BUILD -DVAR_ARRAYS -DFLOAT_APPROX -I$OPUS/include -I$OPUS/celt -I$OPUS/silk -I$OPUS/src \
  core/audio.c core/silk.c core/base.c $OPUS/src/{opus,opus_decoder,opus_multistream,opus_multistream_decoder,extensions}.c \
  $OPUS/celt/{bands,celt,celt_decoder,celt_lpc,cwrs,entcode,entdec,entenc,kiss_fft,laplace,mathops,mdct,modes,pitch,quant_bands,rate,vq}.c
module control 2 64 -w -isystem core/libc -DMBEDTLS_CONFIG_FILE='"control.h"' -Icore/config -I$MBEDTLS/include -I$MBEDTLS/library -I$ENET/include \
  core/control.c core/base.c $ENET/{callbacks,host,list,packet,peer,protocol}.c \
  $MBEDTLS/library/{aes,gcm,block_cipher,platform_util,constant_time}.c
module host 12 256 -w -isystem core/libc -DMBEDTLS_CONFIG_FILE='"host.h"' -Icore/config -I$MBEDTLS/include -I$MBEDTLS/library \
  core/host.c core/base.c $MBEDTLS/library/{aes,asn1parse,asn1write,base64,bignum,bignum_core,block_cipher,cipher,cipher_wrap,constant_time,ecdh,ecdsa,ecp,ecp_curves,gcm,md,oid,pem,pk,pk_ecc,pk_wrap,pkparse,pkwrite,platform,platform_util,rsa,rsa_alt_helpers,sha256,sha512,ssl_ciphersuites,ssl_client,ssl_msg,ssl_tls,ssl_tls12_client,x509,x509_create,x509_crt,x509write,x509write_crt}.c
ls -l web/*.wasm
