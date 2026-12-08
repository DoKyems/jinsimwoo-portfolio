export type Category = { id: string; name: string };
export type MenuItem = {
  id: string;
  categoryId: string;
  name: string;
  price: number;
  unit: string;
  description: string;
  photo: string | null;
};
export type MenuData = { categories: Category[]; items: MenuItem[] };
export type MenuSnapshot = MenuData & { revision: number };
