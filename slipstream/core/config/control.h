// What the control module needs of mbed TLS: AES-GCM and nothing else
#define MBEDTLS_AES_C
#define MBEDTLS_GCM_C
#define MBEDTLS_AES_ROM_TABLES
#define MBEDTLS_GCM_LARGE_TABLE
