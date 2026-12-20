"use client";

// konbi: plugins' entries in the account menu (lib/plugin-sandbox/account-menu.ts),
// drawn as the menu's own rows.

import { useSyncExternalStore } from "react";
import { Check, iconForName, Puzzle } from "@/components/icons";
import { cn } from "@/lib/utils";
import {
  allAccountMenus, noAccountMenus, pressAccountMenu, subscribeAccountMenus,
  type AccountMenuDot, type AccountMenuItem, type RegisteredAccountMenu,
} from "@/lib/plugin-sandbox/account-menu";

export const ACCOUNT_DOT: Record<AccountMenuDot, string> = {
  online: "bg-success",
  away: "bg-warning",
  busy: "bg-destructive",
  offline: "bg-muted-foreground",
};

export function useAccountMenus(): RegisteredAccountMenu[] {
  return useSyncExternalStore(subscribeAccountMenus, allAccountMenus, noAccountMenus);
}

function Lead({ item, iconClassName }: { item: AccountMenuItem; iconClassName: string }) {
  const Icon = item.icon ? iconForName(item.icon) ?? Puzzle : null;
  return (
    <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center", iconClassName)}>
      {item.dot ? <span className={cn("h-2.5 w-2.5 rounded-full", ACCOUNT_DOT[item.dot])} data-dot={item.dot} />
        : item.emoji ? <span className="text-sm leading-none">{item.emoji}</span>
        : Icon ? <Icon className="h-full w-full" /> : null}
    </span>
  );
}

export function AccountMenuEntries({ menus, onChoose, className, itemClassName, headingClassName = "px-3", iconClassName = "w-4 h-4" }: {
  menus: RegisteredAccountMenu[];
  /** Called with every press, before the plugin hears it: the menu closes. */
  onChoose: () => void;
  /** Of each plugin's group. */
  className?: string;
  itemClassName: string;
  headingClassName?: string;
  iconClassName?: string;
}) {
  return menus.map((menu) => (
    <div key={menu.pluginId} role="group" aria-label={menu.title} className={className} data-account-menu={menu.pluginId}>
      {menu.title && <p className={cn("pt-1.5 pb-1 text-xs font-medium text-muted-foreground", headingClassName)}>{menu.title}</p>}
      {menu.items.map((item) => (
        <button
          key={item.id}
          type="button"
          role={item.checked === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={item.checked}
          disabled={item.disabled}
          data-account-menu-item={item.id}
          onClick={() => {
            onChoose();
            void pressAccountMenu(menu.pluginId, item.id);
          }}
          className={cn(itemClassName, item.disabled && "opacity-50")}
        >
          <Lead item={item} iconClassName={iconClassName} />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{item.label}</span>
            {item.note && <span className="block truncate text-xs text-muted-foreground">{item.note}</span>}
          </span>
          {item.checked && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
        </button>
      ))}
    </div>
  ));
}
