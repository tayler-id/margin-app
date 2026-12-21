#include <sys/types.h>

/// 1 when the process runs under a sandbox, 0 when it does not, and -1 when the system will not say.
int margin_sandboxed(pid_t pid);

/// 0 when the process's sandbox lets it look up the Mach service `name`, and 1 when it refuses it.
int margin_sandbox_allows_lookup(pid_t pid, const char *name);
