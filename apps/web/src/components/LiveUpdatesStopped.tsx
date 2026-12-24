import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert.tsx";

/** For when the browser no longer reconnects by itself. */
export function LiveUpdatesStopped() {
  return (
    <Alert className="m-3 w-auto flex-none">
      <AlertTitle>Live updates stopped</AlertTitle>
      <AlertDescription>Reload the page to continue.</AlertDescription>
    </Alert>
  );
}
