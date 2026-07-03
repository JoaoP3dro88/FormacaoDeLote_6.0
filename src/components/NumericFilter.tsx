import { useState, useRef, useEffect } from 'react';
import './NumericFilter.css';

type NumericFilterProps = {
  values: number[];
  onFilterChange: (filter: NumericFilterState) => void;
  columnName: string;
  currentFilter: NumericFilterState;
  onSort?: (direction: 'asc' | 'desc' | null) => void;
  sortDirection?: 'asc' | 'desc' | null;
};

export type NumericFilterState = {
  mode: 'all' | 'specific' | 'greater' | 'less';
  specificValues: Set<number>;
  comparisonValue: number | null;
};

export function NumericFilter({
  values,
  onFilterChange,
  columnName,
  currentFilter,
  onSort,
  sortDirection
}: NumericFilterProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [comparisonInput, setComparisonInput] = useState('');
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 });
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const uniqueValues = Array.from(new Set(values)).sort((a, b) => a - b);

  const isFiltered = currentFilter.mode !== 'all';

  // Calcular posição do dropdown
  useEffect(() => {
    if (dropdownOpen && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const dropdownHeight = 500; // altura máxima aproximada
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
  }, [dropdownOpen]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSortClick = (direction: 'asc' | 'desc') => {
    if (!onSort) return;
    if (sortDirection === direction) {
      onSort(null);
    } else {
      onSort(direction);
    }
  };

  const handleSpecificValueToggle = (value: number) => {
    const newSet = new Set(currentFilter.specificValues);
    if (newSet.has(value)) {
      newSet.delete(value);
    } else {
      newSet.add(value);
    }
    
    // Se não há valores selecionados, volta para 'all'
    if (newSet.size === 0) {
      onFilterChange({
        mode: 'all',
        specificValues: new Set(),
        comparisonValue: null
      });
    } else {
      // Automaticamente muda para modo 'specific' ao selecionar
      onFilterChange({
        mode: 'specific',
        specificValues: newSet,
        comparisonValue: null
      });
    }
  };

  const handleSelectAll = () => {
    onFilterChange({
      mode: 'specific',
      specificValues: new Set(uniqueValues),
      comparisonValue: null
    });
  };

  const handleDeselectAll = () => {
    onFilterChange({
      mode: 'all',
      specificValues: new Set(),
      comparisonValue: null
    });
  };

  const handleComparisonApply = (mode: 'greater' | 'less') => {
    const value = parseFloat(comparisonInput);
    if (!isNaN(value)) {
      onFilterChange({
        mode,
        specificValues: new Set(),
        comparisonValue: value
      });
      setDropdownOpen(false);
    } else {
      alert('Por favor, insira um valor numérico válido');
    }
  };

  const filteredValues = uniqueValues.filter(val =>
    val.toString().includes(searchTerm)
  );

  return (
    <div className="numeric-filter-container" ref={dropdownRef}>
      {onSort && (
        <div className="sort-buttons">
          <button
            className={`sort-btn ${sortDirection === 'asc' ? 'active' : ''}`}
            onClick={() => handleSortClick('asc')}
            title="Ordenar crescente"
          >
            ▴
          </button>
          <button
            className={`sort-btn ${sortDirection === 'desc' ? 'active' : ''}`}
            onClick={() => handleSortClick('desc')}
            title="Ordenar decrescente"
          >
            ▾
          </button>
        </div>
      )}
      
      <button
        ref={buttonRef}
        className={`numeric-filter-button ${isFiltered ? 'filtered' : ''}`}
        onClick={() => setDropdownOpen(!dropdownOpen)}
        title={`Filtrar ${columnName}`}
      >
        {isFiltered ? '⊙' : '⊚'}
      </button>

      {dropdownOpen && (
        <div 
          className="numeric-filter-dropdown"
          style={{
            top: `${dropdownPosition.top}px`,
            left: `${dropdownPosition.left}px`
          }}
        >
          <div className="numeric-filter-header">
            <strong>{columnName}</strong>
          </div>

          {/* Limpar filtro */}
          <div className="filter-mode-section">
            <button 
              onClick={handleDeselectAll}
              style={{ 
                width: '100%', 
                padding: '6px', 
                backgroundColor: currentFilter.mode === 'all' ? '#e8f5e9' : 'white',
                border: '1px solid #ddd',
                borderRadius: '4px',
                cursor: 'pointer',
                fontWeight: currentFilter.mode === 'all' ? 'bold' : 'normal'
              }}
            >
              ✓ Mostrar todos
            </button>
          </div>

          <div className="filter-divider"></div>

          {/* Comparação numérica */}
          <div className="comparison-section">
            <div style={{ fontSize: '11px', fontWeight: 'bold', marginBottom: '6px' }}>
              Filtro por comparação:
            </div>
            <div className="comparison-input-group">
              <input
                type="number"
                step="0.01"
                placeholder="Digite um valor..."
                value={comparisonInput}
                onChange={(e) => setComparisonInput(e.target.value)}
                className="comparison-input"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && comparisonInput) {
                    handleComparisonApply('greater');
                  }
                }}
              />
            </div>
            <div className="comparison-buttons">
              <button
                onClick={() => handleComparisonApply('greater')}
                className={currentFilter.mode === 'greater' ? 'active' : ''}
                title="Maior que"
                disabled={!comparisonInput}
              >
                &gt; Maior que
              </button>
              <button
                onClick={() => handleComparisonApply('less')}
                className={currentFilter.mode === 'less' ? 'active' : ''}
                title="Menor que"
                disabled={!comparisonInput}
              >
                &lt; Menor que
              </button>
            </div>
            {(currentFilter.mode === 'greater' || currentFilter.mode === 'less') && currentFilter.comparisonValue !== null && (
              <div className="comparison-active">
                Filtrando: {currentFilter.mode === 'greater' ? 'Maior que' : 'Menor que'} {currentFilter.comparisonValue}
              </div>
            )}
          </div>

          <div className="filter-divider"></div>

          {/* Seleção específica */}
          <div className="specific-selection-section">
            <div style={{ fontSize: '11px', fontWeight: 'bold', marginBottom: '6px' }}>
              Selecionar valores específicos:
            </div>
            
            <input
              type="text"
              placeholder="Buscar..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="filter-search"
            />

            <div className="filter-actions">
              <button onClick={handleSelectAll}>Selecionar todos</button>
              <button onClick={handleDeselectAll}>Limpar</button>
            </div>

            <div className="filter-values-list">
              {filteredValues.map((value) => (
                <label key={value} className="filter-value-item">
                  <input
                    type="checkbox"
                    checked={currentFilter.specificValues.has(value)}
                    onChange={() => handleSpecificValueToggle(value)}
                  />
                  {value}
                </label>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
