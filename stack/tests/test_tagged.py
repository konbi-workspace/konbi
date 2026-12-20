import os, sys, types, unittest
# its neighbours, not needed here: no directory, no Chatto
for name in ("accounts", "chatto"): sys.modules[name] = types.ModuleType(name)
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "chat-service"))
import tagged

class Tagged(unittest.TestCase):
    def test_keeps_only_what_names_the_tag(self):
        def call(uid, method, body):
            if "Search" in method:
                return {"results": [{"message": {"id": i, "roomId": "R1", "actorId": "U1", "body": text}} for i, text in
                                    (("1", "voir #Projet-X demain"), ("2", "le projet-x avance"), ("3", "#projet-xy"))]}
            if "Rooms" in method: return {"rooms": [{"room": {"id": "R1", "name": "général"}}]}
            return {"users": [{"user": {"id": "U1", "displayName": "Ada"}}]}
        said = tagged.messages("ada", "Projet X", call)["messages"]
        self.assertEqual([(m["id"], m["who"], m["room"], m["path"]) for m in said], [("1", "Ada", "général", "r/R1/m/1")])

if __name__ == "__main__": unittest.main()
