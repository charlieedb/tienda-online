import { useEffect, useRef, useState } from "react";
import { CHECKOUT_PAYMENTS, PICKUP_ADDRESS, type PaymentMethod } from "@/lib/checkoutPayment";
import { Icon } from "./Icons";

const methods = Object.keys(CHECKOUT_PAYMENTS) as PaymentMethod[];
const brands = [
  ["Mercado Pago", "mercado-pago.svg"],
  ["Visa", "visa.svg"],
  ["Mastercard", "mastercard.svg"],
  ["Go Cuotas", "gocuotas.png"],
];
const mapQuery = encodeURIComponent(`Joma Group, ${PICKUP_ADDRESS}, Argentina`);

export function CheckoutPayment({ value, onChange, disabled = false, deliveryOnly = false }: {
  value: PaymentMethod | "";
  onChange: (method: PaymentMethod) => void;
  disabled?: boolean;
  deliveryOnly?: boolean;
}) {
  return (
    <section className={`checkout-payment ${disabled ? "is-disabled" : ""}`} role="group" aria-labelledby="checkout-payment-title">
      <h3 id="checkout-payment-title">¿Cómo vas a abonar?</h3>
      <div className="checkout-payment-options">
        {methods.filter((method) => !deliveryOnly || method !== "pickup").map((method) => (
          <button id={`checkout-payment-${method}`} key={method} type="button" disabled={disabled}
            className={value === method ? "is-active" : ""} aria-pressed={value === method}
            onClick={() => onChange(method)}>
            <span>{CHECKOUT_PAYMENTS[method].label}</span>
            <span className="checkout-payment-mark" aria-hidden="true">{value === method ? "✓" : ""}</span>
          </button>
        ))}
      </div>
      {value === "pickup" ? <PickupDetails disabled={disabled}/> : null}
    </section>
  );
}

export function PickupDetails({ disabled = false }: { disabled?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mapOpen, setMapOpen] = useState(false);

  useEffect(() => {
    if (mapOpen) dialog.current?.showModal();
  }, [mapOpen]);

  return (
    <>
      <p id="checkout-payment-note" className="checkout-payment-note">
        Podés abonar en efectivo, con Mercado Pago, tarjetas de crédito Visa y Mastercard, Go Cuotas o transferencias.
      </p>
      <ul className="checkout-payment-brands">
        {brands.map(([name, file]) => <li key={name}><img src={`/payment/${file}`} alt={name}/></li>)}
      </ul>
        <button className="checkout-location-button" type="button" disabled={disabled} onClick={() => setMapOpen(true)}>
          <span aria-hidden="true">📍</span><span>Ver ubicación del local</span>
        </button>
      <dialog ref={dialog} className="checkout-pickup-map" aria-labelledby="checkout-pickup-title" onClose={() => setMapOpen(false)}
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
        <div className="checkout-pickup-content">
          <header className="checkout-head">
            <div><h2 id="checkout-pickup-title">Retiro en el local</h2><p>{PICKUP_ADDRESS}</p></div>
            <button type="button" aria-label="Cerrar mapa" onClick={() => dialog.current?.close()}><Icon name="close"/></button>
          </header>
          {mapOpen ? <iframe title="Mapa de Joma Group" src={`https://maps.google.com/maps?q=${mapQuery}&z=16&output=embed`} referrerPolicy="no-referrer-when-downgrade" allowFullScreen/> : null}
          <a href={`https://www.google.com/maps/dir/?api=1&destination=${mapQuery}`} target="_blank" rel="noopener noreferrer">Cómo llegar en Google Maps ↗</a>
        </div>
      </dialog>
    </>
  );
}
