"use client";

// konbi: which apps the bar holds, on a phone and on a computer, and where the webmail opens.
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp } from "@/components/icons";
import { SettingItem, SettingsSection, ToggleSwitch } from "./settings-section";
import { useHomeApps } from "@/components/home/use-home-apps";
import { useSettingsStore } from "@/stores/settings-store";
import { HOME_ONLY, homeLayoutOf, MAX_PHONE_APPS, phoneApps, type HomeLayout } from "@/lib/home/layout";

export function BarSection() {
  const t = useTranslations("home");
  const stored = useSettingsStore((s) => s.homeLayout);
  const updateSetting = useSettingsStore((s) => s.updateSetting);
  const layout = homeLayoutOf(stored);
  const save = (patch: Partial<HomeLayout>) => updateSetting("homeLayout", { ...layout, ...patch });
  const apps = useHomeApps().filter((a) => a.id !== "mail" && a.id !== "settings" && !a.inCalendar && !HOME_ONLY.includes(a.id));
  const inBar = phoneApps(layout, apps.map((a) => a.id));
  const ordered = [...inBar.map((id) => apps.find((a) => a.id === id)!), ...apps.filter((a) => !inBar.includes(a.id))];

  const move = (id: string, by: number) => {
    const next = [...inBar];
    const from = next.indexOf(id), to = from + by;
    if (to < 0 || to >= next.length) return;
    [next[from], next[to]] = [next[to], next[from]];
    save({ phone: next });
  };
  const arrow = "rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30";

  return (
    <SettingsSection id="bar" title={t("settings_title")} description={t("settings_description", { count: MAX_PHONE_APPS })}>
      <SettingItem label={t("start_label")} description={t("start_description")}>
        <ToggleSwitch checked={layout.start} onChange={(start) => save({ start })} ariaLabel={t("start_label")} testId="setting-start-on-home" />
      </SettingItem>
      <div role="table" aria-label={t("settings_title")} className="text-sm">
        <div role="row" className="flex items-center gap-3 py-1 text-xs text-muted-foreground">
          <span role="columnheader" className="flex-1">{t("apps")}</span>
          <span role="columnheader" className="w-32 text-center">{t("on_phone")}</span>
          <span role="columnheader" className="w-20 text-center">{t("on_computer")}</span>
        </div>
        {ordered.map((app) => {
          const phone = inBar.includes(app.id);
          return (
            <div role="row" key={app.id} data-bar-app={app.id} className="flex items-center gap-3 py-1.5 border-t border-border">
              <span role="cell" className="flex flex-1 items-center gap-2 min-w-0"><app.icon className="w-4 h-4 shrink-0" /><span className="truncate">{app.title}</span></span>
              <span role="cell" className="w-32 flex items-center justify-center gap-1">
                <button type="button" className={arrow} disabled={!phone || inBar[0] === app.id} onClick={() => move(app.id, -1)} aria-label={t("up", { name: app.title })}><ArrowUp className="w-3.5 h-3.5" /></button>
                <ToggleSwitch
                  checked={phone}
                  disabled={!phone && inBar.length >= MAX_PHONE_APPS}
                  onChange={(on) => save({ phone: on ? [...inBar, app.id] : inBar.filter((id) => id !== app.id) })}
                  ariaLabel={t("show_phone", { name: app.title })}
                />
                <button type="button" className={arrow} disabled={!phone || inBar[inBar.length - 1] === app.id} onClick={() => move(app.id, 1)} aria-label={t("down", { name: app.title })}><ArrowDown className="w-3.5 h-3.5" /></button>
              </span>
              <span role="cell" className="w-20 flex justify-center">
                <ToggleSwitch
                  checked={!layout.hidden.includes(app.id)}
                  onChange={(on) => save({ hidden: on ? layout.hidden.filter((id) => id !== app.id) : [...layout.hidden, app.id] })}
                  ariaLabel={t("show_computer", { name: app.title })}
                />
              </span>
            </div>
          );
        })}
      </div>
    </SettingsSection>
  );
}
