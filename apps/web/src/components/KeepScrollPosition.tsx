import { Component, createRef, type ReactNode } from "react";

/** A link, and how far it was from the top of the window. */
interface Anchor {
  link: Element;
  top: number;
}

/**
 * Keeps the rows you are looking at in place when rows above them come, go or move. At the top nothing is
 * held, so that a new first row shows. Browsers do part of this by themselves, but not when rows move, and
 * not all of them do. Give the scrolling element `overflow-anchor: none`, or both would correct it.
 *
 * It is a class because only `getSnapshotBeforeUpdate` can measure right before the page changes.
 */
export class KeepScrollPosition extends Component<{ children: ReactNode }> {
  readonly #content = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(): Anchor | null {
    const scroller = this.#scroller();
    if (!scroller || scroller.scrollTop === 0) return null;

    const { top, bottom } = scroller.getBoundingClientRect();
    const isVisible = (link: Element) => {
      const box = link.getBoundingClientRect();
      return box.top >= top && box.bottom <= bottom;
    };
    const links = [...(this.#content.current?.querySelectorAll("tbody a") ?? [])];
    // The focused row matters most.
    const focused = links.find((link) => link === document.activeElement);
    const link = focused && isVisible(focused) ? focused : links.find(isVisible);
    return link ? { link, top: link.getBoundingClientRect().top } : null;
  }

  override componentDidUpdate(_props: unknown, _state: unknown, anchor: Anchor | null) {
    const scroller = this.#scroller();
    if (!scroller || !anchor?.link.isConnected) return;
    scroller.scrollTop += anchor.link.getBoundingClientRect().top - anchor.top;
  }

  override render() {
    return (
      <div ref={this.#content} className="h-full">
        {this.props.children}
      </div>
    );
  }

  /** The page's own scrolling area. */
  #scroller() {
    return this.#content.current?.closest("main");
  }
}
