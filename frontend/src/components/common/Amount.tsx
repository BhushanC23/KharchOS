import { CURRENCY_SYMBOL } from '../../config/appConfig';
import { useApp } from '../../context/contextStore';
import { formatCurrency } from '../../utils/format';

interface AmountProps {
  value: number;
  className?: string;
  showSign?: boolean;
}

export function Amount({ value, className = '', showSign = false }: AmountProps) {
  const { privacyMode } = useApp();

  if (privacyMode) {
    return (
      <span
        className={`font-mono-nums inline-flex items-center select-none transition-opacity duration-150 ${className}`}
        aria-label="Hidden amount"
      >
        <span className="tracking-wider opacity-90">{CURRENCY_SYMBOL} ••••</span>
      </span>
    );
  }

  return (
    <span className={`font-mono-nums transition-opacity duration-150 ${className}`}>
      {formatCurrency(value, { showSign })}
    </span>
  );
}
