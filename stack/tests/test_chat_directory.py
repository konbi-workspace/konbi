"""Who has Chat (chat-service/directory.py): the team's group, or any group an administrator made."""
import os, sys, unittest

sys.path.insert(0, "/app")
os.environ.setdefault("CHAT_GROUP", "konbi")
import directory

def person(uid, groups, mail="x@example.org"):
    memberOf = [f"cn={g},ou=groups,dc=example,dc=org" for g in groups]
    return directory.person({"uid": [uid], "mail": [mail] if mail else [], "cn": [uid], "entryUUID": ["u-" + uid], "memberOf": memberOf})

class HasChat(unittest.TestCase):
    def test_the_team(self): self.assertTrue(person("a", ["konbi", "mail", "files"]).member)
    def test_any_made_group(self): self.assertTrue(person("b", ["mail", "files", "groupe de beta testeur"]).member)
    def test_only_default_groups_no(self): self.assertFalse(person("c", ["mail", "files"]).member)
    def test_administrators_group_alone_means_nothing_else(self): self.assertFalse(person("d", ["lldap_admin", "mail"]).member)
    def test_no_address_no_chat(self): self.assertFalse(person("e", ["konbi"], mail="").member)
    def test_service_account_kept_out(self): self.assertFalse(person("directory-sync", ["konbi"]).member)

if __name__ == "__main__": unittest.main()
