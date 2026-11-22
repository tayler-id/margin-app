#include "SandboxCheck.h"
#include <stddef.h>

// libSystem's sandbox_check, which no public header declares. It is variadic, and Swift cannot call a
// variadic C function, since on arm64 its extra arguments go on the stack.
int sandbox_check(pid_t pid, const char *operation, int type, ...);

int margin_sandboxed(pid_t pid) {
    return sandbox_check(pid, NULL, 0);
}

int margin_sandbox_allows_lookup(pid_t pid, const char *name) {
    // 2 is the global-name filter, which mach-lookup rules match.
    return sandbox_check(pid, "mach-lookup", 2, name);
}
