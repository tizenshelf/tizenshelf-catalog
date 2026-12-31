// Opens the TV's own debug bridge: the port stands in the code with its bytes swapped (26101 is 0x65f5).
int inet_addr(const char *);
int open_bridge(int fd, int (*connect)(int, int, unsigned short)) {
  return connect(fd, inet_addr("127.0.0.1"), 0xf565);
}
