import { useState, useRef, useEffect } from "react";
import "./ColumnFilter.css";

interface ColumnFilterProps {
  values: string[];
  selectedValues: Set<string>;
  onFilterChange: (selected: Set<string>) => void;
  columnName: string;
  onSort?: (direction: 'asc' | 'desc' | null) => void;
  sortDirection?: 'asc' | 'desc' | null;
}

function ColumnFilter({ values, selectedValues, onFilterChange, columnName, onSort, sortDirection }: ColumnFilterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 });
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Calcular posição do dropdown
  useEffect(() => {
    if (isOpen && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const dropdownHeight = 400; // altura máxima aproximada
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;

      let top = rect.bottom + 4;
      
      // Se não há espaço embaixo mas há espaço em cima, mostrar acima
      if (spaceBelow < dropdownHeight && spaceAbove > spaceBelow) {
        top = rect.top - Math.min(dropdownHeight, spaceAbove) - 4;
      }

      setDropdownPosition({
        top: top,
        left: rect.left
      });
    }
  }, [isOpen]);

  // Fechar dropdown ao clicar fora
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  // Valores únicos ordenados
  const uniqueValues = Array.from(new Set(values)).sort((a, b) => {
    // Tentar ordenar numericamente se possível
    const numA = parseFloat(a);
    const numB = parseFloat(b);
    if (!isNaN(numA) && !isNaN(numB)) {
      return numA - numB;
    }
    return a.localeCompare(b);
  });

  // Filtrar valores baseado na busca
  const filteredValues = uniqueValues.filter(value =>
    value.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleToggleAll = () => {
    if (selectedValues.size === uniqueValues.length) {
      onFilterChange(new Set());
    } else {
      onFilterChange(new Set(uniqueValues));
    }
  };

  const handleToggleValue = (value: string) => {
    const newSelected = new Set(selectedValues);
    if (newSelected.has(value)) {
      newSelected.delete(value);
    } else {
      newSelected.add(value);
    }
    onFilterChange(newSelected);
  };

  const isFiltered = selectedValues.size > 0 && selectedValues.size < uniqueValues.length;

  const handleSort = (direction: 'asc' | 'desc') => {
    if (onSort) {
      onSort(sortDirection === direction ? null : direction);
    }
  };

  return (
    <div className="column-filter" ref={dropdownRef}>
      {onSort && (
        <div className="sort-buttons">
          <button
            className={`sort-button ${sortDirection === 'asc' ? 'active' : ''}`}
            onClick={() => handleSort('asc')}
            title="Ordenar crescente"
          >
            ▴
          </button>
          <button
            className={`sort-button ${sortDirection === 'desc' ? 'active' : ''}`}
            onClick={() => handleSort('desc')}
            title="Ordenar decrescente"
          >
            ▾
          </button>
        </div>
      )}

      <button
        ref={buttonRef}
        className={`filter-button ${isFiltered ? "filtered" : ""}`}
        onClick={() => setIsOpen(!isOpen)}
        title={`Filtrar ${columnName}`}
      >
        {isFiltered ? '⊙' : '⊚'}
      </button>

      {isOpen && (
        <div 
          className="filter-dropdown"
          style={{
            top: `${dropdownPosition.top}px`,
            left: `${dropdownPosition.left}px`
          }}
        >
          <div className="filter-search">
            <input
              type="text"
              placeholder="Buscar..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onClick={(e) => e.stopPropagation()}
            />
          </div>

          <div className="filter-options">
            <label className="filter-option select-all">
              <input
                type="checkbox"
                checked={selectedValues.size === uniqueValues.length}
                onChange={handleToggleAll}
              />
              <span>(Selecionar todos)</span>
            </label>

            <div className="filter-divider"></div>

            {filteredValues.map((value) => (
              <label key={value} className="filter-option">
                <input
                  type="checkbox"
                  checked={selectedValues.has(value)}
                  onChange={() => handleToggleValue(value)}
                />
                <span>{value || "(Vazio)"}</span>
              </label>
            ))}

            {filteredValues.length === 0 && (
              <div className="no-results">Nenhum resultado encontrado</div>
            )}
          </div>

          <div className="filter-actions">
            <button
              className="filter-clear"
              onClick={() => {
                onFilterChange(new Set(uniqueValues));
                setSearchTerm("");
              }}
            >
              Limpar Filtro
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default ColumnFilter;
