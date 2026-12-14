"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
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

  useEffect(() => () => requestRef.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
    setStatus(`Выбрано место: ${suggestion.label}`);
    setQuery("");
  }

  return (
    <div className={styles.root}>
      <label htmlFor="event-venue">Место</label>
      <input
        id="event-venue"
        name="venue"
        maxLength={120}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Площадка или адрес"
      />
      <p className={styles.hint}>Введите улицу или адрес и найдите точку. После выбора её можно переместить на карте.</p>

      <form className={styles.search} onSubmit={submit}>
        <label className="sr-only" htmlFor="event-venue-search">Адрес для поиска</label>
        <input
          id="event-venue-search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setResults([]);
            setStatus("");
            setError("");
          }}
          placeholder="Например, вул. Соборна, Кременчук"
          autoComplete="street-address"
          minLength={3}
          aria-describedby="venue-search-help"
          aria-invalid={Boolean(error)}
        />
        <button className="textbtn" type="submit" disabled={busy || query.trim().length < 3}>
          {busy ? "Ищем…" : "Найти адрес"}
        </button>
      </form>
      <small id="venue-search-help" className={styles.attribution}>Поиск по данным OpenStreetMap · Photon</small>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {status && <p className={styles.status} role="status" aria-live="polite">{status}</p>}
      {results.length > 0 && (
        <ul className={styles.results} aria-label="Варианты адреса">
          {results.map((suggestion) => (
            <li key={`${suggestion.coordinates.join(",")}:${suggestion.label}`}>
              <button className={styles.result} type="button" onClick={() => select(suggestion)}>
                <span className={styles.pin} aria-hidden="true">⌖</span>
                <span>{suggestion.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
