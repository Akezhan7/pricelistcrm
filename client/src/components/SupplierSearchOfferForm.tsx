import React, { useEffect, useState } from 'react';
import { Alert, Button, Input, Select } from './ui';
import type { Market } from '../types';
import supplierSearchApi, { getSearchError, type SearchSupplier } from '../services/supplierSearchApi';

export function SupplierSearchOfferForm({ taskId, onSaved, onCancel }: {
  taskId: number;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [markets, setMarkets] = useState<Market[]>([]);
  const [phone, setPhone] = useState('');
  const [matched, setMatched] = useState<{ phone: string; suppliers: SearchSupplier[] }>();
  const [selected, setSelected] = useState('');
  const [marketId, setMarketId] = useState('');
  const [sectorId, setSectorId] = useState('');
  const [name, setName] = useState('');
  const [row, setRow] = useState('');
  const [container, setContainer] = useState('');
  const [price, setPrice] = useState('');
  const [error, setError] = useState('');
  const [marketError, setMarketError] = useState('');
  const [matchError, setMatchError] = useState('');
  const [matchRevision, setMatchRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const normalizedPhone = phone.trim();
  const validPhone = normalizedPhone.replace(/\D/g, '').length >= 10;
  const matchesReady = matched?.phone === normalizedPhone;
  const matches = matchesReady ? matched.suppliers : [];
  const sectors = markets.find((market) => market.id === Number(marketId))?.sectors || [];

  useEffect(() => {
    const controller = new AbortController();
    supplierSearchApi.markets(controller.signal).then(setMarkets).catch(() => {
      if (!controller.signal.aborted) setMarketError('Не удалось загрузить адреса рынков');
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!validPhone) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const suppliers = await supplierSearchApi.matchSuppliers(normalizedPhone, controller.signal);
        if (!controller.signal.aborted) setMatched({ phone: normalizedPhone, suppliers });
      } catch (matchFailure) {
        if (!controller.signal.aborted) setMatchError(getSearchError(matchFailure, 'Не удалось проверить телефон'));
      }
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [normalizedPhone, validPhone, matchRevision]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !matchesReady) return;
    setError('');
    setBusy(true);
    try {
      await supplierSearchApi.saveSupplier(taskId, matches.length ? {
        supplierId: Number(selected), price,
      } : {
        name, phone: normalizedPhone, marketId: Number(marketId),
        sectorId: sectorId ? Number(sectorId) : undefined, row, container, price,
      });
      onSaved();
    } catch (saveError) {
      setError(getSearchError(saveError, 'Не удалось добавить поставщика'));
      setMatchRevision((revision) => revision + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-3 rounded-lg border border-border-subtle p-3" onSubmit={submit}>
      <Input id="search-supplier-phone" label="Телефон" type="tel" required maxLength={32}
        value={phone} onChange={(event) => {
          setPhone(event.target.value);
          setMatched(undefined);
          setSelected('');
          setMatchError('');
        }} />
      {matches.length > 0 ? (
        <Select label="Поставщик уже есть в CRM" required value={selected} onChange={(event) => setSelected(event.target.value)}>
          <option value="">Выберите поставщика</option>
          {matches.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name} · {supplier.address}</option>)}
        </Select>
      ) : (
        <>
          <Input id="search-supplier-name" label="Имя или название" required maxLength={100}
            value={name} onChange={(event) => setName(event.target.value)} />
          <Select label="Рынок" required value={marketId} disabled={!markets.length} onChange={(event) => {
            setMarketId(event.target.value);
            setSectorId('');
          }}>
            <option value="">Выберите рынок</option>
            {markets.map((market) => <option key={market.id} value={market.id}>{market.name}</option>)}
          </Select>
          {sectors.length > 0 && (
            <Select label="Место" value={sectorId} onChange={(event) => setSectorId(event.target.value)}>
              <option value="">Без уточнения места</option>
              {sectors.map((sector) => <option key={sector.id} value={sector.id}>{sector.name}</option>)}
            </Select>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Input label="Ряд" maxLength={50} value={row} onChange={(event) => setRow(event.target.value)} />
            <Input label="Контейнер" maxLength={50} value={container} onChange={(event) => setContainer(event.target.value)} />
          </div>
          {marketError && <Alert variant="error">{marketError}</Alert>}
        </>
      )}
      <Input id="search-offer-price" label="Цена за единицу, ₸" type="number" inputMode="decimal"
        min="0" max="99999999.99" step="0.01" required value={price} onChange={(event) => setPrice(event.target.value)} />
      {(error || matchError) && <Alert variant="error">{error || matchError}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" loading={busy}
          disabled={!matchesReady || (matches.length ? !selected : !marketId)}>Добавить поставщика</Button>
        <Button variant="outline" size="lg" disabled={busy} onClick={onCancel}>Отмена</Button>
      </div>
    </form>
  );
}
