// The same from a library: 2790 is 0x0ae6.
int inet_addr(const char *);
const char *const word = "system"; // a word and no call: native_starts_programs does not match
int open_store(int fd, int (*connect)(int, int, unsigned short)) {
  return connect(fd, inet_addr("127.0.0.1"), 0xe60a);
}
