"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./VenueSearch.module.css";
import { searchVenues, type VenueSuggestion } from "./photonSearch";

type VenueSearchProps = {
  value: string;
  onChange: (value: string) => void;
  onSelect: (suggestion: VenueSuggestion) => void;
};

export function VenueSearch({ value, onChange, onSelect }: VenueSearchProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<VenueSuggestion[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const requestRef = useRef<AbortController | null>(null);
  const venueInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => () => requestRef.current?.abort(), []);

  function changeQuery(value: string) {
    requestRef.current?.abort();
    requestRef.current = null;
    setBusy(false);
    setQuery(value);
    setResults([]);
    setStatus("");
    setError("");
  }

  async function submit() {
    if (busy) return;

    const normalizedQuery = query.trim();
    if (normalizedQuery.length < 3) {
      setError("Введите не менее трёх символов адреса.");
      setResults([]);
      setStatus("");
      return;
    }

    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(new DOMException("Search timed out", "TimeoutError")), 8_000);
    setBusy(true);
    setError("");
    setStatus("");
    setResults([]);

    try {
      const suggestions = await searchVenues(normalizedQuery, controller.signal);
      if (controller.signal.aborted) return;
      setResults(suggestions);
      setStatus(suggestions.length ? `Найдено вариантов: ${suggestions.length}. Выберите адрес.` : "Адреса не найдены. Уточните запрос или отметьте место на карте.");
    } catch (cause) {
      if (requestRef.current !== controller) return;
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Не удалось найти адрес.");
      else if (controller.signal.reason instanceof DOMException && controller.signal.reason.name === "TimeoutError") setError("Поиск занял слишком много времени. Попробуйте ещё раз.");
    } finally {
      window.clearTimeout(timeout);
      if (requestRef.current === controller) {
        requestRef.current = null;
        setBusy(false);
      }
    }
  }

  function select(suggestion: VenueSuggestion) {
    onChange(suggestion.label);
    onSelect(suggestion);
    setResults([]);
    setError("");
    setStatus("Точка на карте обновлена.");
    setQuery("");
    venueInput.current?.focus();
  }

  return (
    <section className={styles.root} aria-labelledby="event-venue-heading" aria-busy={busy}>
      <div className={styles.heading}>
        <h3 id="event-venue-heading">Место встречи</h3>
        <p>Укажите площадку и отметьте точку на карте.</p>
      </div>

      <label className={styles.field} htmlFor="event-venue">Название места
        <input
          ref={venueInput}
          id="event-venue"
          name="venue"
          maxLength={120}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Например, кофейня или городской парк"
          autoComplete="off"
        />
      </label>

      <div className={styles.search} role="search">
        <div className={styles.field}>
          <label htmlFor="event-venue-search">Найти адрес на карте</label>
          <span className={styles.searchControls}>
            <input
              id="event-venue-search"
              value={query}
              onChange={(event) => {
                changeQuery(event.target.value);
              }}
              placeholder="Улица, номер дома, город"
              autoComplete="street-address"
              minLength={3}
              aria-describedby="venue-search-help"
              aria-invalid={Boolean(error)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void submit();
                }
              }}
            />
            <button className={styles.searchButton} type="button" onClick={() => void submit()} disabled={busy || query.trim().length < 3}>
              {busy ? "Ищем…" : "Найти"}
            </button>
          </span>
        </div>
      </div>
      <small id="venue-search-help" className={styles.attribution}>Адреса получены из OpenStreetMap через Photon. Точку можно уточнить на карте.</small>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {status && <p className={styles.status} role="status" aria-live="polite">{status}</p>}
      {results.length > 0 && (
        <ul className={styles.results} aria-label="Подходящие адреса">
          {results.map((suggestion) => (
            <li key={`${suggestion.coordinates.join(",")}:${suggestion.label}`}>
              <button className={styles.result} type="button" onClick={() => select(suggestion)}>
                <span>{suggestion.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
