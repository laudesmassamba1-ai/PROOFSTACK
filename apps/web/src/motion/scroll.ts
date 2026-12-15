import { prefersReducedMotion } from "./tokens.js";

/**
 * Scroll-linked reveals for the public site.
 *
 * GSAP is fetched after the page is interactive: the text is in the document and visible
 * without it, so a slow network costs an effect and never a sentence. An element already
 * on screen when GSAP arrives is left alone, which is what keeps the first screen still.
 *
 * A title comes up line by line, once. What follows it arrives as soon as it enters the screen.
 */
export function revealOnScroll(root: HTMLElement): () => void {
  if (prefersReducedMotion()) return () => undefined;
  let cancelled = false;
  let revert: (() => void) | undefined;

  const start = async () => {
    const [{ gsap }, { ScrollTrigger }, { SplitText }] = await Promise.all([
      import("gsap"),
      import("gsap/ScrollTrigger"),
      import("gsap/SplitText"),
      document.fonts?.ready,
    ]);
    if (cancelled) return;
    gsap.registerPlugin(ScrollTrigger, SplitText);
    const context = gsap.context(() => {
      for (const element of root.querySelectorAll<HTMLElement>("[data-rise]")) {
        if (element.getBoundingClientRect().top < window.innerHeight) continue;
        if (element.matches("h2")) {
          const split = SplitText.create(element, {
            type: "lines",
            mask: "lines",
            linesClass: "rise-line",
          });
          gsap.fromTo(
            split.lines,
            { yPercent: 108 },
            {
              yPercent: 0,
              duration: 0.75,
              ease: "expo.out",
              stagger: 0.09,
              // The heading goes back to plain text: a later resize wraps it as usual.
              onComplete: () => split.revert(),
              scrollTrigger: { trigger: element, start: "top 96%", once: true },
            }
          );
          continue;
        }
        const order = Number(element.dataset.rise) || 0;
        gsap.fromTo(
          element,
          { y: 24, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.5,
            delay: Math.min(order, 4) * 0.06,
            ease: "power3.out",
            // As soon as it enters: a reader never meets an empty place where a sentence is.
            scrollTrigger: { trigger: element, start: "top 98%", once: true },
          }
        );
      }
    }, root);
    revert = () => context.revert();
  };

  const idle = window.requestIdleCallback
    ? window.requestIdleCallback(() => void start(), { timeout: 1500 })
    : window.setTimeout(() => void start(), 400);

  return () => {
    cancelled = true;
    if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
    else window.clearTimeout(idle);
    revert?.();
  };
}
