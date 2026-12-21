import { useState } from "react";
import { APP_VERSION } from "@/lib/appVersion";
import { buildDeliveryDates, buildDeliveryTimeRanges } from "@/lib/deliverySchedule";
import { DEFAULT_DELIVERY_SCHEDULE } from "@/lib/featuredProducts";
import type { PaymentMethod } from "@/lib/checkoutPayment";
import type { LatLng } from "@/lib/userProfile";
import { CheckoutFields, EMPTY_FORM } from "./CheckoutFields";
import { MapPickerModal } from "./MapPickerModal";

const deliveryDates = buildDeliveryDates(DEFAULT_DELIVERY_SCHEDULE);
const deliveryTimeRanges = buildDeliveryTimeRanges(DEFAULT_DELIVERY_SCHEDULE);
const sampleForm = { ...EMPTY_FORM, nombre: "Cliente de prueba", telefono: "379 000 0000", provincia: "Corrientes", localidad: "Corrientes Capital", direccion: "Av. Maipú 1000" };

export function CheckoutPaymentPreview() {
  const [method, setMethod] = useState<PaymentMethod | "">("");
  const [pickupFirst, setPickupFirst] = useState(false);
  const [form, setForm] = useState(sampleForm);
  const [deliveryDate, setDeliveryDate] = useState(deliveryDates[0]?.value ?? "");
  const [deliveryTimeRange, setDeliveryTimeRange] = useState(deliveryTimeRanges[0] ?? "");
  const [deliveryLocation, setDeliveryLocation] = useState<LatLng | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");

  function confirm() {
    if (!method) {
      setError("Elegí cómo vas a abonar el pedido.");
      document.getElementById("checkout-payment-cash")?.focus();
      return;
    }
    if (!form.nombre.trim() || !form.telefono.trim() || (method !== "pickup" && (!form.localidad || !form.direccion.trim()))) {
      setError("Completá los datos del pedido para continuar.");
      return;
    }
    setConfirmed(true);
  }

  return (
    <main className="checkout-sheet checkout-preview">
      <header className="checkout-head">
        <div><span>Vista previa local · Beta {APP_VERSION}</span><h2>{confirmed ? "Pedido confirmado" : "Confirmar compra"}</h2></div>
      </header>
      {confirmed ? <>
        <div className="checkout-body">
          <p>{method === "pickup" ? "Nos comunicaremos con vos en breve para coordinar el retiro en el local." : "Nos comunicaremos con vos en breve para coordinar la entrega y la forma de pago."}</p>
          <p className="checkout-notice">Simulación completada. No se envió un pedido real.</p>
        </div>
        <div className="checkout-actions"><button type="button" className="checkout-cancel" onClick={() => setConfirmed(false)}>Volver al formulario</button></div>
      </> : <>
        <div className="checkout-body">
          <section className="checkout-payment" aria-labelledby="checkout-preview-title">
            <h3 id="checkout-preview-title">Comparar ubicación del retiro</h3>
            <div className="checkout-payment-options">
              <button type="button" aria-pressed={!pickupFirst} className={!pickupFirst ? "is-active" : ""} onClick={() => setPickupFirst(false)}>En forma de pago</button>
              <button type="button" aria-pressed={pickupFirst} className={pickupFirst ? "is-active" : ""} onClick={() => setPickupFirst(true)}>Al inicio</button>
            </div>
          </section>
          {error ? <p className="checkout-error" role="alert">{error}</p> : null}
          <CheckoutFields form={form} setForm={setForm} paymentMethod={method}
            onPaymentChange={(value) => { setMethod(value); setError(""); }}
            deliveryDates={deliveryDates} deliveryDate={deliveryDate} setDeliveryDate={setDeliveryDate}
            deliveryTimeRanges={deliveryTimeRanges} deliveryTimeRange={deliveryTimeRange} setDeliveryTimeRange={setDeliveryTimeRange}
            deliveryLocation={deliveryLocation} clearDeliveryLocation={() => setDeliveryLocation(null)}
            openDeliveryMap={() => setMapOpen(true)} pickupTotal="$ 15.000" pickupFirst={pickupFirst}/>
        </div>
        <div className="checkout-actions">
          <button type="button" className="checkout-cancel" onClick={() => { setMethod(""); setError(""); setForm(sampleForm); setDeliveryLocation(null); }}>Reiniciar</button>
          <button type="button" className="checkout-submit" onClick={confirm}>Simular envío del pedido</button>
        </div>
        <MapPickerModal open={mapOpen} initial={deliveryLocation} center={deliveryLocation}
          initialQuery={[form.direccion, form.localidad, form.provincia].filter(Boolean).join(", ")}
          onClose={() => setMapOpen(false)} onPick={setDeliveryLocation}/>
      </>}
    </main>
  );
}
