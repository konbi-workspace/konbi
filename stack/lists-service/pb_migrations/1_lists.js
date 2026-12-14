/// <reference path="../pb_data/types.d.ts" />
// Every collection has no API rule: only the hooks' own routes reach the data.
migrate((app) => {
  const text = (name, more) => ({ type: "text", name, max: 2000, ...more });
  const json = (name) => ({ type: "json", name, maxSize: 200000 });
  const dates = [{ type: "autodate", name: "created", onCreate: true }, { type: "autodate", name: "updated", onCreate: true, onUpdate: true }];
  const make = (name, fields, indexes) => app.save(new Collection({ type: "base", name, fields: [...fields, ...dates], indexes: indexes || [] }));
  make("places", [text("name", { required: true })]);
  make("members", [text("place", { required: true }), text("email", { required: true }), text("role", { required: true })],
    ["CREATE UNIQUE INDEX member_once ON members (place, email)"]);
  make("lists", [text("place", { required: true }), text("name", { required: true }), text("kind", { required: true }), text("due"), json("items"), { type: "bool", name: "archived" }],
    ["CREATE INDEX lists_place ON lists (place)"]);
  make("runs", [text("list", { required: true }), text("place", { required: true }), text("day", { required: true }), text("time"), text("email"), text("name"),
    json("answers"), text("note"), json("issues"), { type: "bool", name: "photo" }],
    ["CREATE INDEX runs_place_day ON runs (place, day)"]);
  make("photos", [text("run", { required: true }), { type: "text", name: "data", max: 1500000 }], ["CREATE INDEX photos_run ON photos (run)"]);
}, (app) => {
  for (const name of ["photos", "runs", "lists", "members", "places"]) app.delete(app.findCollectionByNameOrId(name));
});
