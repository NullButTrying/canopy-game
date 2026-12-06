#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <malloc.h>

#include <coreinit/screen.h>
#include <coreinit/thread.h>
#include <coreinit/time.h>
#include <vpad/input.h>
#include <whb/proc.h>

static void draw_screen(int screen, const char *selected)
{
    OSScreenClearBufferEx(screen, 0x102040FF);
    OSScreenPutFontEx(screen, 2, 1, "Wii U eShop");
    OSScreenPutFontEx(screen, 2, 3, "Free games and homebrew");
    OSScreenPutFontEx(screen, 2, 5, "----------------------------------------");
    OSScreenPutFontEx(screen, 4, 7, selected);
    OSScreenPutFontEx(screen, 2, 10, "A: Open    B: Back");
    OSScreenPutFontEx(screen, 2, 11, "UP/DOWN: Browse    HOME: Exit");
    OSScreenPutFontEx(screen, 2, 14, "Catalogue connection: not configured");
    OSScreenPutFontEx(screen, 2, 15, "Downloads: not configured");
    OSScreenPutFontEx(screen, 2, 18, "Independent homebrew project");
    OSScreenFlipBuffersEx(screen);
}

int main(void)
{
    WHBProcInit();
    OSScreenInit();

    const size_t tv_size = OSScreenGetBufferSizeEx(SCREEN_TV);
    const size_t drc_size = OSScreenGetBufferSizeEx(SCREEN_DRC);
    void *tv_buffer = memalign(0x100, tv_size);
    void *drc_buffer = memalign(0x100, drc_size);

    if (!tv_buffer || !drc_buffer) {
        if (tv_buffer) free(tv_buffer);
        if (drc_buffer) free(drc_buffer);
        OSScreenShutdown();
        WHBProcShutdown();
        return 1;
    }

    OSScreenSetBufferEx(SCREEN_TV, tv_buffer);
    OSScreenSetBufferEx(SCREEN_DRC, drc_buffer);
    OSScreenEnableEx(SCREEN_TV, true);
    OSScreenEnableEx(SCREEN_DRC, true);

    const char *items[] = {
        "> Featured free software",
        "> Games",
        "> Demos",
        "> Homebrew",
        "> Favourites",
        "> Download manager",
        "> Settings"
    };
    const int item_count = (int)(sizeof(items) / sizeof(items[0]));
    int selected = 0;

    while (WHBProcIsRunning()) {
        VPADStatus pad;
        VPADReadError error;
        if (VPADRead(VPAD_CHAN_0, &pad, 1, &error) > 0) {
            if (pad.trigger & VPAD_BUTTON_UP)
                selected = (selected + item_count - 1) % item_count;
            if (pad.trigger & VPAD_BUTTON_DOWN)
                selected = (selected + 1) % item_count;
        }

        draw_screen(SCREEN_TV, items[selected]);
        draw_screen(SCREEN_DRC, items[selected]);
        OSSleepTicks(OSMillisecondsToTicks(16));
    }

    free(tv_buffer);
    free(drc_buffer);
    OSScreenShutdown();
    WHBProcShutdown();
    return 0;
}
