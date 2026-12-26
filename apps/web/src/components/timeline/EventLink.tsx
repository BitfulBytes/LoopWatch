import type { ComponentProps, MouseEvent } from "react";
import { navigate } from "wouter/use-browser-location";
import { eventHash } from "@/routes.ts";

interface EventLinkProps extends Omit<ComponentProps<"a">, "href"> {
  eventId: string;
}

/**
 * Selects an event on the current page. Not a `Link`, because each of those follows the address, and a
 * long session has thousands. See `use-selected-event.ts`.
 */
export function EventLink({ eventId, onClick, ...props }: EventLinkProps) {
  const href = eventHash(eventId);

  function select(event: MouseEvent<HTMLAnchorElement>) {
    // Those open a new tab or window.
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0)
      return;
    onClick?.(event);
    if (event.defaultPrevented) return;
    // The browser would scroll the row to the top.
    event.preventDefault();
    navigate(href);
  }

  return <a {...props} href={href} onClick={select} />;
}
