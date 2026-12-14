/// <reference path="../pb_data/types.d.ts" />
// Days a list is due, reports followed until closed, places archived instead of deleted, and the
// company's dish sheets.
migrate((app) => {
  const add = (name, ...fields) => { const c = app.findCollectionByNameOrId(name); for (const f of fields) c.fields.add(f); app.save(c); };
  add("places", new BoolField({ name: "archived" }));
  add("lists", new JSONField({ name: "days", maxSize: 200 }), new BoolField({ name: "track" }));
  add("runs", new TextField({ name: "state" }), new TextField({ name: "closed_by" }), new TextField({ name: "closed_at" }), new TextField({ name: "closed_note", max: 1000 }));
  app.save(new Collection({
    type: "base", name: "sheets",
    fields: [{ type: "text", name: "name", required: true, max: 120 }, { type: "text", name: "category", max: 60 }, { type: "json", name: "allergens", maxSize: 4000 },
      { type: "text", name: "body", max: 20000 }, { type: "bool", name: "archived" },
      { type: "autodate", name: "created", onCreate: true }, { type: "autodate", name: "updated", onCreate: true, onUpdate: true }],
  }));
}, (app) => { app.delete(app.findCollectionByNameOrId("sheets")); });
