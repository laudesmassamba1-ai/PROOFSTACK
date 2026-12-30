import { PaddlePricingTable } from "../components/marketing/PaddlePricingTable.js";
import { ClosingBand, SitePage } from "../components/marketing/Site.js";

export function Pricing() {
  return (
    <SitePage>
      <PaddlePricingTable />
      <ClosingBand />
    </SitePage>
  );
}
