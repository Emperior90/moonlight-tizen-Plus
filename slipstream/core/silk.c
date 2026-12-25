// Opus has two parts. The PC only uses the one for low delay, so the other one (SILK, made for speech) isn't built in here.
#include "API.h"
opus_int silk_Get_Decoder_Size(opus_int* size) { return *size = 0; }
opus_int silk_InitDecoder(void* state) { return (void)state, 0; }
opus_int silk_ResetDecoder(void* state) { return (void)state, 0; }
opus_int silk_Decode(void* state, silk_DecControlStruct* control, opus_int lost, opus_int first, ec_dec* range, opus_int16* out,
                     opus_int32* count, int arch) {
  return (void)state, (void)control, (void)lost, (void)first, (void)range, (void)out, (void)count, (void)arch, -1;
}
