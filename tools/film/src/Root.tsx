import { Composition, Folder, Still } from "remotion";
import { LinkedIn, ShareDefault, SharePricing, ShareProduct, Square, XHeader } from "./Banners";
import { FILM, Film } from "./Film";
import { LOOP, Loop } from "./Loop";

export function Root() {
  return (
    <>
      <Composition id="film" component={Film} durationInFrames={FILM} fps={30} width={1920} height={1080} />
      <Composition id="visite" component={Loop} durationInFrames={LOOP} fps={30} width={1600} height={1000} />
      <Folder name="Bannieres">
        <Still id="og-default" component={ShareDefault} width={1200} height={630} defaultProps={{ locale: "fr" as const }} />
        <Still id="og-product" component={ShareProduct} width={1200} height={630} defaultProps={{ locale: "fr" as const }} />
        <Still id="og-pricing" component={SharePricing} width={1200} height={630} defaultProps={{ locale: "fr" as const }} />
        <Still id="linkedin" component={LinkedIn} width={1584} height={396} />
        <Still id="x" component={XHeader} width={1500} height={500} />
        <Still id="square" component={Square} width={1080} height={1080} />
      </Folder>
    </>
  );
}
