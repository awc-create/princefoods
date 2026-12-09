// src/app/cart/page.tsx
import CartClient from './CartClient';

export const metadata = {
  // The root layout's template is '%s | Prince Foods', so the suffix is added
  // for us — spelling it out here produced 'Basket | Prince Foods | Prince Foods'.
  title: 'Basket'
};

export default function CartPage() {
  return <CartClient />;
}
