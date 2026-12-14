import { PricingTable } from "../components/marketing/PricingTable.js";
import { ClosingBand, SitePage } from "../components/marketing/Site.js";

export function Pricing() {
  return (
    <SitePage>
      <PricingTable />
      <ClosingBand />
    </SitePage>
  );
}
