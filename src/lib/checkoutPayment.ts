export const PICKUP_STREET = "Av. Maipú 7249";
export const PICKUP_ADDRESS = `${PICKUP_STREET}, Corrientes Capital`;

export const CHECKOUT_PAYMENTS = {
  cash: { label: "Efectivo al Recibir", timing: "on_delivery", note: "Abonará al momento de recibir la mercadería." },
  transfer: { label: "Transferencia al Recibir", timing: "on_delivery", note: "Abonará al momento de recibir la mercadería." },
  pickup: { label: "Retiro en el local", timing: "on_pickup", note: "Abonará al retirar el pedido en el local." },
} as const;

export type PaymentMethod = keyof typeof CHECKOUT_PAYMENTS;
