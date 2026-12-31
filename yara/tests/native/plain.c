// No rule may match: a connection to another port of the TV, and a name that only begins like system().
int inet_addr(const char *);
int system_ready(void);
int open_other(int fd, int (*connect)(int, int, unsigned short)) {
  return system_ready() && connect(fd, inet_addr("127.0.0.1"), 0x901f);
}
