export type ContinenteCatalogConfiguratorValues = {
  confirmed?: string | null;
};

export interface ContinenteCatalogConfiguratorRpc {
  /** Returns the canonical URL for the whole Continente catalog. */
  resourceUrl(): Promise<string>;
}
