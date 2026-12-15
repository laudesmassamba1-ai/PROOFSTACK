import { prefersReducedMotion } from "./tokens.js";

/**
 * Scroll-linked reveals for the public site.
 *
 * GSAP is fetched after the page is interactive: the text is in the document and visible
 * without it, so a slow network costs an effect and never a sentence. An element already
 * on screen when GSAP arrives is left alone, which is what keeps the first screen still.
 *
 * A title comes up line by line, once. What follows it is tied to the scroll and stays quiet.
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
              scrollTrigger: { trigger: element, start: "top 88%", once: true },
            }
          );
          continue;
        }
        const order = Number(element.dataset.rise) || 0;
        gsap.fromTo(
          element,
          { y: 56 + order * 18, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            ease: "power2.out",
            scrollTrigger: {
              trigger: element,
              start: "top 96%",
              end: `top ${Math.max(76, 84 - order * 3)}%`,
              scrub: 0.4,
            },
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
