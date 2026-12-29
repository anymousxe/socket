// Runs when the app loads this library, before Chromium's main().
extern void socket_blink_start(void);

__attribute__((constructor)) static void SocketStart(void) {
  socket_blink_start();
}
