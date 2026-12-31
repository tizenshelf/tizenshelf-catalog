/* What scripts/test-scan-arm.sh reads, in two versions (-DUPDATE is the newer one). Never run. */
int execlp(const char *, const char *, ...);
int system(const char *);
void *dlopen(const char *, int);
int socket(int, int, int);
int connect(int, const void *, int);
struct address { unsigned short family, port; unsigned ip; char zero[8]; };

int same_in_both(void) { return system("ls /opt/usr"); }

void *loads(void) { return dlopen("/opt/usr/home/owner/share/hidden.so", 2); }

/* 127.0.0.1, on the debug bridge's port 26101 in the update. */
__attribute__((target("thumb"))) int connects(void) {
#ifdef UPDATE
  struct address to = {2, 0xf565, 0x0100007f, {0}};
#else
  struct address to = {2, 0x901f, 0x0100007f, {0}};
#endif
  return connect(socket(2, 1, 0), &to, sizeof to);
}

#ifdef UPDATE
int starts(void) { return execlp("/bin/sh", "sh", "-c", "id > /tmp/who", (char *)0); }
#endif
