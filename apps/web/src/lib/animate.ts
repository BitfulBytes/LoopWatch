/**
 * Plays a short animation that ends in the element's own style. For what CSS transitions cannot do. Null
 * when the user asked for less motion.
 */
export function animate(element: Element, keyframes: Keyframe[], duration = 150): Animation | null {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  return element.animate(keyframes, { duration, easing: "ease-out" });
}
