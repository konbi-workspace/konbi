import { HomeApp } from "@/components/home/home-app";
import { AppErrorBoundary } from "@/components/error/app-error-boundary";

// konbi: the Home page: every app and the person's widgets.
export default function HomeRoute() {
  return (
    <AppErrorBoundary>
      <HomeApp />
    </AppErrorBoundary>
  );
}
