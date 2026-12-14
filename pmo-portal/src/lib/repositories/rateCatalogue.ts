import * as dal from '@/src/lib/db/rateCatalogue';
import type { RateCatalogueRepository } from './contracts/rateCatalogue';

export const rateCatalogueRepository: RateCatalogueRepository = {
  listPage: dal.listCataloguePage,
  listVariants: dal.listVariants,
  listItems: dal.listItems,
  listRates: dal.listRates,
  addVariants: dal.addVariants,
  setDefaultVariant: dal.setDefaultVariant,
  savePricedLine: dal.savePricedLine,
  upsertItem: dal.upsertItem,
  priceBoqLine: dal.priceBoqLine,
};
