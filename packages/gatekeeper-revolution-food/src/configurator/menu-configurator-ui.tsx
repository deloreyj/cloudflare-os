import {
  Field,
  h,
  Section,
  type ConfiguratorUISpec,
} from "@gadgets/configurator-ui";
export default {
  initial: {},
  isReady() {
    return true;
  },
  resourceUrl() {
    return "https://therevolutionfood.pt/";
  },
  render() {
    return (
      <Section>
        <Field
          label="Revolution Food"
          description="Menu atual e ligação para um carrinho preenchido. A compra é concluída na Revolution Food."
        />
      </Section>
    );
  },
} satisfies ConfiguratorUISpec<{}, {}>;
