import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { prefersReducedMotion } from "../../motion/tokens.js";

const COPY = {
  fr: {
    label:
      "Sur un site d'exemple, le navigateur avance au clavier, écrit un nom, suit un lien, puis recommence sur un téléphone.",
    play: "Lire la boucle",
    pause: "Mettre en pause",
  },
  en: {
    label:
      "On an example site, the browser moves by keyboard, types a name, follows a link, then starts again on a phone.",
    play: "Play the loop",
    pause: "Pause",
  },
} as const;

/**
 * The eight-second loop of a visit, drawn for this page on an invented site.
 *
 * It plays only while it is on screen, never on its own when reduced motion is asked for,
 * and always has a pause button: it lasts more than five seconds.
 */
export function VisitLoop() {
  const { locale } = useI18n();
  const copy = COPY[locale];
  const video = useRef<HTMLVideoElement | null>(null);
  /** What the reader asked for; scrolling away and back must not undo it. */
  const wanted = useRef(true);
  const [playing, setPlaying] = useState(false);
  const file = locale === "fr" ? "/film/visite" : "/film/visite-en";

  // biome-ignore lint/correctness/useExhaustiveDependencies: another language is another video
  useEffect(() => {
    const node = video.current;
    if (!node) return;
    if (prefersReducedMotion()) wanted.current = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        // A browser may refuse to start a video by itself: the button is still there.
        if (entry?.isIntersecting && wanted.current) void node.play().catch(() => undefined);
        else node.pause();
      },
      { threshold: 0.35 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [file]);

  const toggle = () => {
    const node = video.current;
    if (!node) return;
    wanted.current = node.paused;
    if (node.paused) void node.play().catch(() => undefined);
    else node.pause();
  };

  return (
    <figure className="st-loop">
      <video
        key={file}
        ref={video}
        width={1600}
        height={1000}
        muted
        loop
        playsInline
        preload="none"
        poster={`${file}.jpg`}
        aria-label={copy.label}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      >
        <source src={`${file}.webm`} type="video/webm" />
        <source src={`${file}.mp4`} type="video/mp4" />
      </video>
      <button type="button" onClick={toggle}>
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
        {playing ? copy.pause : copy.play}
      </button>
    </figure>
  );
}
