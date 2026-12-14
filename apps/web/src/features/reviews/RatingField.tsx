import { Star } from "lucide-react";
import styles from "./Reviews.module.css";

export function RatingField({
  name,
  legend,
  value,
  onChange,
  disabled = false,
}: {
  name: string;
  legend: string;
  value: number | null;
  onChange: (rating: number) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className={styles.ratingField}>
      <legend>{legend}</legend>
      <div className={styles.ratingOptions} role="radiogroup" aria-label={legend}>
        {[1, 2, 3, 4, 5].map((rating) => (
          <label className={styles.ratingChoice} key={rating}>
            <input
              type="radio"
              name={name}
              value={rating}
              checked={value === rating}
              required
              disabled={disabled}
              onChange={() => onChange(rating)}
            />
            <span aria-hidden="true"><Star fill={value !== null && rating <= value ? "currentColor" : "none"} /></span>
            <span className={styles.srOnly}>{rating} из 5</span>
          </label>
        ))}
      </div>
      <span className={styles.ratingHint}>{value === null ? "Выберите оценку" : `${value} из 5`}</span>
    </fieldset>
  );
}
