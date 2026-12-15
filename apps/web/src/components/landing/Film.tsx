import { Play } from "lucide-react";
import { useRef, useState } from "react";
import "../../styles/film.css";

/**
 * The 34-second film. Nothing is downloaded before the reader asks for it, except the
 * poster; it has no sound and says so through its text alternative.
 */
export function Film({ fr }: { fr: boolean }) {
  const video = useRef<HTMLVideoElement | null>(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const file = fr ? "/film/proofcore-fr" : "/film/proofcore-en";
  return (
    <figure className="film">
      {/* biome-ignore lint/a11y/useMediaCaption: nobody speaks; every sentence is on screen. */}
      <video
        key={file}
        ref={video}
        width={1920}
        height={1080}
        controls={started}
        playsInline
        preload="none"
        poster={`${file}.jpg`}
        aria-label={
          fr
            ? "Film : trois clients, une visite au clavier puis au téléphone, les cinq contrôles un par un, un échec corrigé et revérifié, l'assistant, le terminal, puis le nom PROOFCORE. Toutes les phrases sont écrites à l'écran."
            : "Film: three customers, a visit by keyboard then by phone, the five checks one by one, a failure fixed and checked again, the assistant, the terminal, then the PROOFCORE name. Every sentence is written on screen."
        }
      >
        <source src={`${file}.webm`} type="video/webm" />
        <source src={`${file}.mp4`} type="video/mp4" />
      </video>
      {started ? null : (
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            setStarted(true);
            video.current?.play().catch((error: unknown) => {
              // Pressing pause while it loads also rejects: that is not a failure.
              if (error instanceof DOMException && error.name === "AbortError") return;
              setStarted(false);
              setFailed(true);
            });
            video.current?.focus();
          }}
        >
          <span>
            <Play size={20} fill="currentColor" aria-hidden="true" />
            {fr ? "Voir le film" : "Watch the film"}
          </span>
          {failed ? (
            <em role="alert">
              {fr
                ? "Le film n'a pas pu se charger. Réessayez."
                : "The film could not load. Try again."}
            </em>
          ) : null}
        </button>
      )}
    </figure>
  );
}
