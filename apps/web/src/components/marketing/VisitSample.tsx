import { useLayoutEffect, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { prefersReducedMotion } from "../../motion/tokens.js";
import { StatusIcon, verdictLabel } from "../v2/StatusMark.js";
import { SAMPLE_VISIT } from "./visit.js";

const SECONDS = 24;
const STEP_MS = 460;
const LAST = SAMPLE_VISIT.length;

/**
 * The real visit of our own site, replayed once in a few seconds.
 *
 * Every line is in the document from the start, in its final words: the replay only says
 * when each verdict came in. Without motion, the visit is simply finished.
 */
export function VisitSample({ foot }: { foot: string }) {
  const { locale } = useI18n();
  const [step, setStep] = useState(LAST);

  useLayoutEffect(() => {
    if (prefersReducedMotion()) return;
    setStep(0);
    let at = 0;
    let timer = window.setTimeout(function next() {
      at += 1;
      setStep(at);
      if (at < LAST) timer = window.setTimeout(next, STEP_MS);
    }, 900);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <figure className="st-visit">
      <figcaption>
        <strong>proofcore.online</strong>
        <span>
          {Math.round((step / LAST) * SECONDS)}
          {" "}s
        </span>
      </figcaption>
      <ol>
        {SAMPLE_VISIT.map((line, index) => {
          const done = index < step;
          return (
            <li
              key={line.label.en}
              data-verdict={done ? line.verdict : "untested"}
              data-state={done ? "done" : index === step ? "now" : "next"}
            >
              <StatusIcon
                key={done ? "done" : "wait"}
                verdict={done ? line.verdict : "untested"}
                size={16}
              />
              <div>
                <strong>{line.label[locale]}</strong>
                <span>
                  <span className="sr-only">{verdictLabel(line.verdict, locale)} : </span>
                  {line.detail[locale]}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      <p>{foot}</p>
    </figure>
  );
}
