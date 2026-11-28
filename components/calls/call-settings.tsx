"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ToggleSwitch } from "@/components/settings/settings-section";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { choosePreferences, closeCallSettings, useCallStore } from "@/lib/calls/controller";
import type { CallPreferences } from "@/lib/calls/types";
import { CameraPreview, DeviceFields, useDeviceSetup } from "./device-setup";

function Settings({ preferences }: { preferences: CallPreferences }) {
  const t = useTranslations("calls");
  const [camera, setCamera] = useState(false);
  // Opening these settings is asking to try the microphone.
  const setup = useDeviceSetup({ microphone: true, camera, preferences });
  return (
    <Dialog
      isOpen
      onClose={closeCallSettings}
      inPage
      title={t("settings_title")}
      description={t("settings_hint")}
      testId="call-settings"
      footer={<Button onClick={closeCallSettings}>{t("done")}</Button>}
    >
      <div className="space-y-4 pt-4">
        <CameraPreview stream={setup.picture.stream} />
        <div className="flex justify-center">
          <Button variant="outline" size="sm" onClick={() => setCamera(!camera)} data-testid="call-settings-camera">
            {t(camera ? "hide_camera" : "show_camera")}
          </Button>
        </div>
        <DeviceFields setup={setup} preferences={preferences} onChange={choosePreferences} />
        <div className="flex items-start justify-between gap-4 border-t border-border pt-4">
          <div>
            <p className="text-sm font-medium">{t("join_muted")}</p>
            <p className="text-xs text-muted-foreground">{t("join_muted_hint")}</p>
          </div>
          <ToggleSwitch checked={preferences.joinMuted} onChange={(joinMuted) => choosePreferences({ joinMuted })} ariaLabel={t("join_muted")} testId="call-join-muted" />
        </div>
      </div>
    </Dialog>
  );
}

export function CallSettings() {
  const open = useCallStore((s) => s.settingsOpen);
  const preferences = useCallStore((s) => s.preferences);
  return open && preferences ? <Settings preferences={preferences} /> : null;
}
