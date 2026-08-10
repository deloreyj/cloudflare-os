import { Field, h, Section, type ConfiguratorUISpec } from "@gadgets/configurator-ui";
import type {
  ContinenteCatalogConfiguratorRpc,
  ContinenteCatalogConfiguratorValues,
} from "./catalog-configurator-types";

export default {
  initial: { confirmed: "yes" },

  isReady() {
    return true;
  },

  resourceUrl({ ui }) {
    return ui.resourceUrl();
  },

  render() {
    return <Section>
      <Field
        label="Whole-catalog access"
        description="This connection provides read-only access to Continente products, prices, nutrition, stores, and current flyers."
      />
    </Section>;
  },
} satisfies ConfiguratorUISpec<
  ContinenteCatalogConfiguratorRpc,
  ContinenteCatalogConfiguratorValues
>;
