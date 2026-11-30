"""One place for tasks (wiki decisions 48 and 128): with the Tasks app on, the webmail's own
tasks (in the calendar, kept by Stalwart) are off for everyone; without it they are back."""
KEYS = ("enableCalendarTasks", "showTasksOnCalendar")
HIDDEN = {"locked": True, "value": False, "hidden": True}

def apply(policy, tasks_app):
    """Changes the webmail's admin policy for that; says what changed."""
    changed = []
    features = policy.setdefault("features", {})
    if features.get("calendarTasksEnabled", True) == tasks_app:
        features["calendarTasksEnabled"] = not tasks_app
        changed.append("calendar tasks " + ("off" if tasks_app else "on"))
    restrictions, defaults = policy.setdefault("restrictions", {}), policy.setdefault("defaults", {})
    for key in KEYS:
        if tasks_app:
            if restrictions.get(key) != HIDDEN: restrictions[key] = dict(HIDDEN); changed.append(f"{key} locked off")
            if defaults.pop(key, None) is not None: changed.append(f"{key}: no default")
        else:
            if restrictions.pop(key, None) is not None: changed.append(f"{key} unlocked")
            # a default, not a lock: it turns on what the lock left off, never a person's own choice
            if defaults.get(key) is not True: defaults[key] = True; changed.append(f"{key} on by default")
    return changed
