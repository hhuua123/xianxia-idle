export interface MaterialAsset {
  path: string;
  filename: string;
  name: string;
  category: string;
  categoryLabel: string;
  subcategory: string;
  format: string;
  bytes: number;
  usage: 'referenced' | 'inferred' | 'unconfirmed';
  references: string[];
}

export interface MaterialCatalog {
  assets: MaterialAsset[];
}
