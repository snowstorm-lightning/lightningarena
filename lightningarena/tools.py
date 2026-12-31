"""One action schema shared by model instructions and the execution boundary."""

FIELDS = {
    "list_files": (),
    "search": ("query",),
    "read_file": ("path",),
    "file_info": ("path",),
    "write_file": ("path", "text"),
    "edit_file": ("path", "old", "new"),
    "apply_patch": ("patch",),
    "run_tests": (),
    "run_command": ("name",),
    "get_diff": (),
    "finish": (),
}
PAGEABLE = {"list_files", "search", "read_file", "get_diff"}


def check_action(action, tools):
    if action.type not in tools or action.type not in FIELDS:
        raise ValueError("Tool not authorized")
    required = set(FIELDS[action.type])
    actual = set(action.args)
    extra = {"offset"} if action.type in PAGEABLE else set()
    if not required <= actual <= required | extra:
        raise ValueError("Check tool fields")
    if any(not isinstance(action.args[key], str) for key in required):
        raise ValueError("Expected string arguments")
    if "offset" in actual:
        offset = action.args["offset"]
        if not isinstance(offset, int) or isinstance(offset, bool) or offset < 0:
            raise ValueError("Invalid offset")
