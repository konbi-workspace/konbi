"use client";

// konbi: the list of the rail's sides (CORE, SECU, NEWS, TALK), with Settings at its end. It takes the
// place of the Settings entry when there is more than one side.
import { Check, Layers, Mail, MessagesSquare, Rss, Settings, Shield } from "@/components/icons";
import { ContextMenu, ContextMenuCheckItem, ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import { useContextMenu } from "@/hooks/use-context-menu";
import { SIDE_NAMES, type Workspace } from "@/lib/workspaces";
import { cn } from "@/lib/utils";

const ICONS = { core: Mail, secu: Shield, news: Rss, talk: MessagesSquare } as const;

export function WorkspaceMenu({ sides, side, onSwitch, onSettings, label, settingsLabel, active, className, iconClassName, caption }: {
  sides: Workspace[];
  side: Workspace;
  onSwitch: (side: Workspace) => void;
  onSettings: () => void;
  label: string;
  settingsLabel: string;
  /** Settings is on screen. */
  active?: boolean;
  className?: string;
  iconClassName?: string;
  /** Shows the side's name under the icon (phone tab bar). */
  caption?: boolean;
}) {
  const menu = useContextMenu<null>();
  const open = menu.contextMenu.isOpen;
  const close = menu.closeContextMenu;
  return (
    <>
      <button
        type="button"
        data-tour="nav-settings"
        data-workspace-menu=""
        className={cn(className, active ? "text-primary" : "text-muted-foreground hover:text-foreground")}
        title={label}
        aria-label={`${label}: ${SIDE_NAMES[side]}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => (open ? close() : menu.openContextMenuFrom(e.currentTarget, null, "start"))}
      >
        <Layers className={iconClassName} />
        {caption && <span className="text-[0.625rem] font-medium leading-tight truncate max-w-full">{SIDE_NAMES[side]}</span>}
      </button>
      <ContextMenu ref={menu.menuRef} isOpen={open} position={menu.contextMenu.position} onClose={close} label={label}>
        {sides.map((id) => (
          <ContextMenuCheckItem
            key={id}
            kind="radio"
            icon={ICONS[id] ?? Check}
            label={SIDE_NAMES[id]}
            checked={side === id}
            testId={`workspace-${id}`}
            onClick={() => { close(); onSwitch(id); }}
          />
        ))}
        <ContextMenuSeparator />
        <ContextMenuItem icon={Settings} label={settingsLabel} testId="workspace-settings" onClick={() => { close(); onSettings(); }} />
      </ContextMenu>
    </>
  );
}
