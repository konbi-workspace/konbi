"""What a plugin's key may do on port 8004 (drive_service.py).

provision.py gives a plugin a key named for its purpose; the key opens the routes that
plugin calls and nothing else. A route a plugin starts to call is added here
(tests/test_key_routes.py), or it answers 403.
"""
import re

ROUTES = {
    # Drive, bulwark-sftpgo ("drive/projects"): where shared folders are, smaller copies of PDFs,
    # one's own network folders, search by name, tags, the space used,
    # and its questions about projects (answered "none").
    "drive-projects": [("GET", "/project-folder"), ("GET", "/project-folders"), ("GET", "/drive/shared"), ("POST", "/drive/move"),
                       ("GET", "/drive/search"), ("GET", "/drive/usage"), ("GET", "/drive/sites"),
                       ("GET POST", "/drive/tags"), ("GET", "/drive/tags/in"), ("GET", "/drive/tags/items"), ("POST", "/drive/tags/apply"),
                       ("POST", "/drive/tags/moved"), ("POST DELETE", r"/drive/tags/[0-9a-f]{12}"),
                       ("GET", "/drive/shares"), ("GET", "/drive/shares/people"), ("POST", "/drive/shares"), ("POST DELETE", r"/drive/shares/[0-9a-f]{12}"),
                       ("POST", "/drive/shrink"), ("GET", r"/drive/shrink/[A-Za-z0-9_-]+"), ("POST", "/drive/shrink-file"),
                       ("GET POST", "/drive/mounts"), ("DELETE", r"/drive/mounts/[A-Za-z0-9._-]+"),
                       ("GET", "/drive/sync"), ("GET", "/drive/sync/paths"), ("POST", "/drive/sync/devices"), ("POST", "/drive/sync/look"), ("POST", "/drive/sync/offers"), ("POST", "/drive/sync/folders"),
                       ("DELETE", r"/drive/sync/devices/[A-Z0-9-]+"), ("DELETE", r"/drive/sync/folders/[A-Za-z0-9._-]+")],
    # The Tags panel, bulwark-tags ("tags/service"): Drive's tags, listed, their items, a new one.
    "tags-read": [("GET", "/drive/tags")],                              # Photos, to offer them
    "tags-colors": [("GET", "/drive/tags")],                            # Memos, to colour them
    "tags": [("GET POST", "/drive/tags"), ("GET", "/drive/tags/items"), ("POST DELETE", r"/drive/tags/[0-9a-f]{12}")],
}

def allowed(purpose, method, path):
    """May a key made for `purpose` call `method` `path` (without its query)?"""
    return any(method in methods.split() and re.fullmatch(pattern, path) for methods, pattern in ROUTES.get(purpose, ()))
