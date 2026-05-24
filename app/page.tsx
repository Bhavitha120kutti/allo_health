'use client';

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Package,
  Warehouse as WarehouseIcon,
  Clock,
  CheckCircle,
  XCircle,
  AlertTriangle,
  RotateCcw,
  RefreshCw,
  TrendingDown,
  ChevronRight,
  ShieldCheck,
  Send,
  Database,
  Terminal,
} from 'lucide-react';

interface WarehouseStock {
  warehouseId: string;
  warehouseName: string;
  totalUnits: number;
  reservedUnits: number;
  availableUnits: number;
}

interface Product {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  warehouses: WarehouseStock[];
}

interface Reservation {
  id: string;
  productId: string;
  productName: string;
  warehouseId: string;
  warehouseName: string;
  quantity: number;
  status: 'pending' | 'confirmed' | 'released';
  expiresAt: string;
  createdAt: string;
  idempotencyKey: string | null;
}

interface LogEntry {
  id: string;
  timestamp: string;
  method: 'GET' | 'POST' | 'SYSTEM';
  endpoint: string;
  payload: string;
  headerKey: string | null;
  status: number | string;
  type: 'success' | 'warning' | 'error' | 'info';
}

export default function Home() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState<boolean>(true);
  const [activeReservation, setActiveReservation] = useState<Reservation | null>(null);
  const [reservationError, setReservationError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmSuccess, setConfirmSuccess] = useState<boolean>(false);
  const [expiredAlert, setExpiredAlert] = useState<boolean>(false);
  const [selectedQuantities, setSelectedQuantities] = useState<Record<string, number>>({});
  const [selectedWarehouses, setSelectedWarehouses] = useState<Record<string, string>>({});
  const [filterWarehouse, setFilterWarehouse] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [logs, setLogs] = useState<LogEntry[]>([]);

  // Idempotency state control
  const [idempotencyPlayground, setIdempotencyPlayground] = useState<boolean>(false);
  const [customIdempotencyKey, setCustomIdempotencyKey] = useState<string>('');
  const [lastUsedIdempotencyKey, setLastUsedIdempotencyKey] = useState<string>('');

  // Live countdown timer state
  const [timeLeft, setTimeLeft] = useState<number>(0); // in milliseconds
  const [totalTime, setTotalTime] = useState<number>(60000); // 60 seconds default
  const countdownIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Load products on mount
  useEffect(() => {
    fetchProducts();
    // Generate a default idempotency key
    regenerateIdempotencyKey();
    addLog('SYSTEM', 'Terminal initialized', 'Awaiting operator input. Ready for secure live-stock reservation commands.', null, 'INFO', 'info');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch product catalog
  async function fetchProducts() {
    setLoadingProducts(true);
    const start = performance.now();
    try {
      const response = await fetch('/api/products');
      const data = await response.json();
      if (response.ok) {
        setProducts(data);
        // Pre-fill warehouse selectors for each product
        const initialWh: Record<string, string> = {};
        const initialQty: Record<string, number> = {};
        data.forEach((p: Product) => {
          if (p.warehouses && p.warehouses.length > 0) {
            // Find first warehouse with available stock
            const firstAvailable = p.warehouses.find(w => w.availableUnits > 0);
            initialWh[p.id] = firstAvailable ? firstAvailable.warehouseId : p.warehouses[0].warehouseId;
            initialQty[p.id] = 1;
          }
        });
        setSelectedWarehouses(prev => ({ ...initialWh, ...prev }));
        setSelectedQuantities(prev => ({ ...initialQty, ...prev }));
        
        const duration = Math.round(performance.now() - start);
        addLog('GET', '/api/products', '{}', null, `${response.status} OK`, 'success');
      } else {
        throw new Error(data.error || 'Failed to fetch');
      }
    } catch (err: any) {
      addLog('GET', '/api/products', '{}', null, '500 ERROR', 'error');
      console.error(err);
    } finally {
      setLoadingProducts(false);
    }
  }

  // Add system / API log to the visual terminal console
  function addLog(
    method: 'GET' | 'POST' | 'SYSTEM',
    endpoint: string,
    payload: string,
    headerKey: string | null,
    status: number | string,
    type: 'success' | 'warning' | 'error' | 'info'
  ) {
    const newLog: LogEntry = {
      id: Math.random().toString(36).substring(2, 9),
      timestamp: new Date().toLocaleTimeString(),
      method,
      endpoint,
      payload,
      headerKey,
      status,
      type,
    };
    setLogs(prev => [newLog, ...prev].slice(0, 30)); // Maintain last 30 logs
  }

  // Regenerate random idempotency key
  function regenerateIdempotencyKey() {
    const key = 'idem_' + Math.random().toString(36).substring(2, 10).toUpperCase();
    setCustomIdempotencyKey(key);
  }

  // Trigger countdown timer
  function startCountdown(expiresAtStr: string) {
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
    }

    const expiryTime = new Date(expiresAtStr).getTime();
    const startTime = new Date().getTime();
    const duration = expiryTime - startTime;
    setTotalTime(duration > 0 ? duration : 60000);

    const updateTimer = () => {
      const now = new Date().getTime();
      const diff = expiryTime - now;

      if (diff <= 0) {
        setTimeLeft(0);
        if (countdownIntervalRef.current) {
          clearInterval(countdownIntervalRef.current);
        }
        handleReservationExpiry();
      } else {
        setTimeLeft(diff);
      }
    };

    updateTimer();
    countdownIntervalRef.current = setInterval(updateTimer, 100);
  }

  // Handle active countdown reach zero
  function handleReservationExpiry() {
    setExpiredAlert(true);
    setConfirmError(null);
    addLog('SYSTEM', 'Reservation Clock Zero', 'The countdown clock reached 0. Lazy cleanup triggered local release.', null, 'EXPIRED', 'warning');
    // Re-fetch products to update inventory display immediately
    fetchProducts();
  }

  // Clean active interval
  useEffect(() => {
    return () => {
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    };
  }, []);

  // Action: Create Reservation (Secure units)
  async function handleReserve(productId: string) {
    const warehouseId = selectedWarehouses[productId];
    const quantity = selectedQuantities[productId] || 1;
    const selectedProduct = products.find(p => p.id === productId);
    const selectedWhName = selectedProduct?.warehouses.find(w => w.warehouseId === warehouseId)?.warehouseName || '';

    if (!warehouseId) {
      alert('Please select a warehouse first.');
      return;
    }

    setReservationError(null);
    setConfirmError(null);
    setConfirmSuccess(false);
    setExpiredAlert(false);

    // Form headers with optional Idempotency-Key
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    let keyToUse: string | null = null;
    if (idempotencyPlayground && customIdempotencyKey) {
      keyToUse = customIdempotencyKey;
      headers['Idempotency-Key'] = keyToUse;
      setLastUsedIdempotencyKey(keyToUse);
    }

    const payload = JSON.stringify({ productId, warehouseId, quantity });
    const start = performance.now();

    try {
      const response = await fetch('/api/reservations', {
        method: 'POST',
        headers,
        body: payload,
      });

      const data = await response.json();
      const delay = Math.round(performance.now() - start);

      if (response.ok) {
        setActiveReservation(data);
        startCountdown(data.expiresAt);
        // Show success log
        addLog(
          'POST',
          '/api/reservations',
          `{ productId: "${productId.substring(0,6)}...", qty: ${quantity} }`,
          keyToUse,
          `${response.status} Created (${delay}ms)`,
          'success'
        );
        // Toast notifications logic or inline statuses
        fetchProducts(); // Refresh stocks
      } else {
        const errorMsg = data.error || 'Could not reserve stock';
        setReservationError(errorMsg);
        addLog(
          'POST',
          '/api/reservations',
          `{ productId: "${productId.substring(0,6)}...", qty: ${quantity} }`,
          keyToUse,
          `${response.status} CONFLICT / ER`,
          'error'
        );
        
        // Let's scroll system terminal or display error box beautifully
      }
    } catch (err: any) {
      setReservationError(err.message || 'An unexpected connection error occurred.');
      addLog('POST', '/api/reservations', payload, keyToUse, 'FAIL', 'error');
    }
  }

  // Action: Confirm Reservation (Pay)
  async function handleConfirm() {
    if (!activeReservation) return;

    setConfirmError(null);
    const start = performance.now();
    const id = activeReservation.id;
    
    // Setup optional idempotency
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    let keyToUse: string | null = null;
    if (idempotencyPlayground && customIdempotencyKey) {
      keyToUse = customIdempotencyKey + '_confirm';
      headers['Idempotency-Key'] = keyToUse;
    }

    try {
      const response = await fetch(`/api/reservations/${id}/confirm`, {
        method: 'POST',
        headers,
      });
      const data = await response.json();
      const delay = Math.round(performance.now() - start);

      if (response.ok) {
        if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
        setActiveReservation(null);
        setConfirmSuccess(true);
        addLog('POST', `/api/reservations/${id}/confirm`, '{}', keyToUse, `${response.status} OK (${delay}ms)`, 'success');
        fetchProducts(); // Deduct total stock permanently
      } else {
        const errorMsg = data.error || 'Confirmation failed';
        setConfirmError(errorMsg);
        addLog('POST', `/api/reservations/${id}/confirm`, '{}', keyToUse, `${response.status} ERROR`, 'error');
        if (response.status === 410) {
          // If expired
          if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
          setActiveReservation(null);
          setExpiredAlert(true);
          fetchProducts();
        }
      }
    } catch (err: any) {
      setConfirmError(err.message || 'An unexpected connection error occurred.');
      addLog('POST', `/api/reservations/${id}/confirm`, '{}', keyToUse, 'FAIL', 'error');
    }
  }

  // Action: Release early (Cancel)
  async function handleRelease() {
    if (!activeReservation) return;

    const start = performance.now();
    const id = activeReservation.id;

    try {
      const response = await fetch(`/api/reservations/${id}/release`, {
        method: 'POST',
      });
      const data = await response.json();
      const delay = Math.round(performance.now() - start);

      if (response.ok) {
        if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
        setActiveReservation(null);
        addLog('POST', `/api/reservations/${id}/release`, '{}', null, `${response.status} OK (${delay}ms)`, 'info');
        fetchProducts(); // Return stock back
      } else {
        addLog('POST', `/api/reservations/${id}/release`, '{}', null, `${response.status} ERROR`, 'error');
      }
    } catch (err) {
      console.error(err);
      addLog('POST', `/api/reservations/${id}/release`, '{}', null, 'FAIL', 'error');
    }
  }

  // Handle input changes
  const handleQtyChange = (productId: string, val: number) => {
    setSelectedQuantities(prev => ({
      ...prev,
      [productId]: Math.max(1, val),
    }));
  };

  const handleWarehouseChange = (productId: string, warehouseId: string) => {
    setSelectedWarehouses(prev => ({
      ...prev,
      [productId]: warehouseId,
    }));
    // Reset requested quantity limit if needed or just keep
  };

  // Helper calculations
  const filteredProducts = products.filter(p => {
    const matchesSearch = p.name.toLowerCase().includes(searchQuery.toLowerCase()) || p.sku.toLowerCase().includes(searchQuery.toLowerCase());
    if (filterWarehouse === 'all') return matchesSearch;
    return matchesSearch && p.warehouses.some(w => w.warehouseId === filterWarehouse && w.availableUnits > 0);
  });

  // Unique list of warehouses for global filter selector
  const allWarehouses = Array.from(
    new Map(
      products.flatMap(p => p.warehouses).map(w => [w.warehouseId, w.warehouseName])
    ).entries()
  );

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 font-sans selection:bg-teal-500 selection:text-slate-900 pb-16">
      
      {/* Navigation Header */}
      <header className="sticky top-0 z-40 bg-slate-950/80 backdrop-blur-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-18 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="h-10 w-10 bg-teal-500/10 rounded-lg flex items-center justify-center border border-teal-500/20">
              <Package className="h-5 w-5 text-teal-400" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-white">StockLock Hub</h1>
              <p className="text-xs text-slate-400 font-mono">INVENTORY RESERVATION ENGINE v2.0</p>
            </div>
          </div>
          
          <div className="flex items-center space-x-4">
            <button
              id="refresh_catalog_btn"
              onClick={fetchProducts}
              className="p-2 hover:bg-slate-800 text-slate-300 rounded-lg border border-slate-800 hover:border-slate-700 transition flex items-center space-x-2 text-sm"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Poll Status</span>
            </button>
            <div className="hidden md:flex items-center space-x-2 px-3 py-1.5 bg-slate-900 rounded-lg border border-slate-800 text-xs font-mono text-slate-400">
              <span className="w-2 h-2 rounded-full bg-teal-500 animate-pulse" />
              <span>PREVIEW SANDBOX: ACTIVE</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main Layout Grid */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
        
        {/* Left Hand: Product Catalog Grid & Controllers (8 columns) */}
        <section className="lg:col-span-12 xl:col-span-8 flex flex-col space-y-6">
          
          {/* Dashboard Control Bar */}
          <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 flex flex-col md:flex-row gap-4 items-center justify-between">
            <div className="w-full md:w-80 relative">
              <input
                id="search_input"
                type="text"
                placeholder="Search products or SKUs..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-3 pr-10 py-2 bg-slate-900 border border-slate-800 rounded-lg focus:outline-none focus:border-teal-500 text-sm text-slate-100 placeholder-slate-500 transition"
              />
            </div>

            <div className="w-full md:w-auto flex items-center gap-2">
              <span className="text-xs font-mono text-slate-400 uppercase tracking-wider whitespace-nowrap">Warehouse:</span>
              <select
                id="warehouse_filter"
                value={filterWarehouse}
                onChange={(e) => setFilterWarehouse(e.target.value)}
                className="bg-slate-900 border border-slate-800 text-slate-200 text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-teal-500 min-w-[160px]"
              >
                <option value="all">All Warehouses (Available)</option>
                {allWarehouses.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Concurrency Check & Lock Playground Banner */}
          <div className="bg-gradient-to-r from-teal-900/10 via-slate-950 to-slate-950 p-6 rounded-xl border border-teal-500/20 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="space-y-1 max-w-[500px]">
              <div className="flex items-center space-x-2 text-teal-400 font-semibold text-sm">
                <ShieldCheck className="h-4 w-4" />
                <span>Optional Concurrency & Idempotency Testing</span>
              </div>
              <p className="text-xs text-slate-300">
                Turn on the Idempotency Playground to inject custom Headers on stock lock request. Useful for verifying retry safety under distributed networks.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <label className="inline-flex items-center cursor-pointer space-x-2 bg-slate-900 hover:bg-slate-800/80 p-2.5 rounded-lg border border-slate-800 transition">
                <input
                  type="checkbox"
                  checked={idempotencyPlayground}
                  onChange={(e) => setIdempotencyPlayground(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="relative w-9 h-5 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-400 peer-checked:after:bg-slate-900 after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-teal-400" />
                <span className="text-xs font-mono font-medium text-slate-300">Idempotency-Key Trigger</span>
              </label>

              {idempotencyPlayground && (
                <div className="flex items-center space-x-1">
                  <input
                    id="idempotency_key_input"
                    type="text"
                    value={customIdempotencyKey}
                    onChange={(e) => setCustomIdempotencyKey(e.target.value)}
                    className="bg-slate-900/80 border border-slate-800 text-slate-300 text-[11px] font-mono px-2 py-1.5 rounded focus:outline-none focus:border-teal-500 w-36"
                    placeholder="KEY"
                  />
                  <button
                    id="gen_key_btn"
                    onClick={regenerateIdempotencyKey}
                    title="Generate new key"
                    className="p-1.5 bg-slate-800 border border-slate-700 hover:bg-slate-700 rounded text-slate-400 hover:text-white transition"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Catalog Item Grid */}
          {loadingProducts ? (
            <div className="bg-slate-950 rounded-xl p-16 border border-slate-800 flex flex-col items-center justify-center space-y-4">
              <RefreshCw className="h-8 w-8 text-teal-400 animate-spin" />
              <p className="text-sm font-mono text-slate-400">Loading catalog assets...</p>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="bg-slate-950 rounded-xl p-16 border border-slate-800 flex flex-col items-center justify-center text-center space-y-3">
              <div className="p-3 bg-slate-900 rounded-full text-slate-500 border border-slate-800">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <p className="text-slate-300 font-medium">No products matching filters found.</p>
              <p className="text-xs text-slate-500">Refine your search term or filter by different logistics center.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {filteredProducts.map((product) => {
                const currentWarehouseId = selectedWarehouses[product.id] || '';
                const activeQty = selectedQuantities[product.id] || 1;
                const activeWarehouseStock = product.warehouses.find(w => w.warehouseId === currentWarehouseId);
                const hasStockAvailable = activeWarehouseStock ? (activeWarehouseStock.availableUnits > 0) : false;
                const isLimitExceeded = activeWarehouseStock ? (activeQty > activeWarehouseStock.availableUnits) : true;

                return (
                  <motion.div
                    key={product.id}
                    layout
                    id={`product_card_${product.id}`}
                    className="bg-slate-950 rounded-xl border border-slate-800 relative hover:border-slate-700 hover:shadow-lg transition flex flex-col justify-between overflow-hidden"
                  >
                    {/* Catalog card header */}
                    <div className="p-5 border-b border-slate-900">
                      <div className="flex items-start justify-between">
                        <div className="space-y-1">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono bg-slate-900 border border-slate-800 text-teal-400 font-semibold tracking-wide">
                            SKU_ {product.sku}
                          </span>
                          <h3 className="text-base font-medium text-slate-100 mt-1">{product.name}</h3>
                        </div>
                      </div>
                      <p className="text-xs text-slate-400 mt-3 leading-relaxed min-h-[40px]">
                        {product.description}
                      </p>
                    </div>

                    {/* Stock listing levels */}
                    <div className="px-5 py-4 bg-slate-950/40 space-y-3">
                      <h4 className="text-[11px] font-mono font-medium uppercase tracking-wider text-slate-500 flex items-center space-x-1.5">
                        <WarehouseIcon className="h-3.5 w-3.5" />
                        <span>Logistic Levels Per Center</span>
                      </h4>
                      
                      <div className="space-y-2">
                        {product.warehouses.map((wh) => (
                          <div
                            key={wh.warehouseId}
                            onClick={() => handleWarehouseChange(product.id, wh.warehouseId)}
                            className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer transition ${
                              currentWarehouseId === wh.warehouseId
                                ? 'bg-teal-500/5 border-teal-500/40'
                                : 'bg-slate-900/30 border-slate-900 hover:border-slate-800'
                            }`}
                          >
                            <div className="flex items-center space-x-2">
                              <input
                                type="radio"
                                name={`wh_radio_${product.id}`}
                                checked={currentWarehouseId === wh.warehouseId}
                                onChange={() => handleWarehouseChange(product.id, wh.warehouseId)}
                                className="accent-teal-400 h-3.5 w-3.5 cursor-pointer"
                              />
                              <span className="font-medium text-slate-300">{wh.warehouseName}</span>
                            </div>

                            <div className="flex items-center space-x-4 font-mono text-xs">
                              <div className="text-right">
                                <span className={wh.availableUnits > 0 ? 'text-slate-300' : 'text-rose-500 font-semibold'}>
                                  {wh.availableUnits}
                                </span>
                                <span className="text-[10px] text-slate-500">/{wh.totalUnits} units</span>
                              </div>
                              {wh.reservedUnits > 0 && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] bg-amber-500/10 text-amber-400 border border-amber-500/20">
                                  {wh.reservedUnits} held
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Action Block */}
                    <div className="p-5 bg-slate-950 border-t border-slate-900 flex items-center justify-between gap-3">
                      
                      {/* Quantity Controller */}
                      <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 overflow-hidden">
                        <button
                          id={`qty_dec_${product.id}`}
                          disabled={activeQty <= 1 || !hasStockAvailable}
                          onClick={() => handleQtyChange(product.id, activeQty - 1)}
                          className="px-2.5 py-1 text-slate-400 hover:text-white disabled:opacity-30 disabled:hover:text-slate-400 font-mono transition"
                        >
                          -
                        </button>
                        <span className={`px-2 text-xs font-mono font-medium ${hasStockAvailable ? 'text-white' : 'text-slate-500'}`}>
                          {hasStockAvailable ? activeQty : 0}
                        </span>
                        <button
                          id={`qty_inc_${product.id}`}
                          disabled={!hasStockAvailable || (activeWarehouseStock ? activeQty >= activeWarehouseStock.availableUnits : true)}
                          onClick={() => handleQtyChange(product.id, activeQty + 1)}
                          className="px-2.5 py-1 text-slate-400 hover:text-white disabled:opacity-30 disabled:hover:text-slate-400 font-mono transition"
                        >
                          +
                        </button>
                      </div>

                      {/* Reservestock lock handler */}
                      <button
                        id={`reserve_btn_${product.id}`}
                        disabled={!hasStockAvailable || isLimitExceeded || !!activeReservation}
                        onClick={() => handleReserve(product.id)}
                        className={`px-4 py-2 rounded-lg text-xs font-semibold tracking-wide transition flex items-center justify-center space-x-2 flex-grow ${
                          activeReservation
                            ? 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                            : !hasStockAvailable
                            ? 'bg-slate-900 text-rose-500 border border-rose-500/10 cursor-not-allowed'
                            : isLimitExceeded
                            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                            : 'bg-teal-500 hover:bg-teal-400 text-slate-950 font-medium active:scale-95 cursor-pointer shadow-teal-500/10 shadow-lg'
                        }`}
                      >
                        {!!activeReservation ? (
                          <>
                            <Clock className="h-3.5 w-3.5" />
                            <span>LOCK BUSY</span>
                          </>
                        ) : !hasStockAvailable ? (
                          <>
                            <XCircle className="h-3.5 w-3.5" />
                            <span>SOLDOUT IN CENTER</span>
                          </>
                        ) : isLimitExceeded ? (
                          <span>LIMIT RESTRICTED</span>
                        ) : (
                          <>
                            <span>SECURE UNIT LOCK</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}

          {/* Conflict 409 & general inline alerts panel */}
          {reservationError && (
            <motion.div
              layout
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="bg-rose-500/10 border border-rose-500/30 text-rose-400 p-4 rounded-xl flex items-start gap-3"
            >
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
              <div>
                <h5 className="text-xs font-semibold uppercase tracking-wider">Stock Collision Block (HTTP 409)</h5>
                <p className="text-xs mt-1 text-rose-300">
                  {reservationError}. This event has been tracked inside our terminal console below. Click any available stock node to retry.
                </p>
              </div>
            </motion.div>
          )}

        </section>

        {/* Right Hand: Active Checkout Desk & countdown timer (4 columns) */}
        <section className="lg:col-span-12 xl:col-span-4 flex flex-col space-y-6">
          
          <div className="bg-slate-950 rounded-xl border border-slate-800 overflow-hidden sticky top-24">
            
            {/* Header section of desk */}
            <div className="p-4 bg-slate-950 border-b border-slate-900 flex items-center justify-between">
              <h3 className="text-sm font-semibold tracking-wide text-white uppercase font-mono">Ledger Lock Queue</h3>
              <span className="px-2 py-0.5 text-[10px] bg-slate-900 rounded font-mono border border-slate-800 text-slate-400 uppercase">
                {activeReservation ? 'HOLD ACTIVE' : 'OPEN QUEUE'}
              </span>
            </div>

            <div className="p-6">
              
              <AnimatePresence mode="wait">
                
                {/* STATE A: No Action Locked */}
                {!activeReservation && !confirmSuccess && !expiredAlert && (
                  <motion.div
                    key="state-blank"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="py-12 flex flex-col items-center justify-center text-center space-y-4"
                  >
                    <div className="h-16 w-16 bg-slate-900 rounded-full border border-slate-800 flex items-center justify-center text-slate-500">
                      <Clock className="h-8 w-8 animate-pulse text-slate-600" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs text-slate-400 font-medium">No units are currently locked.</p>
                      <p className="text-[11px] text-slate-600 max-w-[240px] leading-relaxed mx-auto">
                        Pick a warehouse stock node on the left, adjust quantity and click &ldquo;Secure Unit Lock&rdquo; to occupy stock.
                      </p>
                    </div>
                  </motion.div>
                )}

                {/* STATE B: Active checkout with precise Circular Ring countdown */}
                {activeReservation && (
                  <motion.div
                    key="state-active-panel"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="space-y-6"
                  >
                    {/* Circle lock animations */}
                    <div className="flex flex-col items-center space-y-4">
                      
                      <div className="relative h-32 w-32 flex items-center justify-center">
                        {/* Circular ring path progress representing time */}
                        <svg className="absolute -rotate-90 h-full w-full">
                          <circle
                            cx="64"
                            cy="64"
                            r="52"
                            className="stroke-slate-800 fill-none"
                            strokeWidth="6"
                          />
                          <motion.circle
                            cx="64"
                            cy="64"
                            r="52"
                            className="stroke-teal-400 fill-none"
                            strokeWidth="6"
                            strokeDasharray={2 * Math.PI * 52}
                            animate={{
                              strokeDashoffset: (2 * Math.PI * 52) * (1 - (timeLeft / totalTime)),
                            }}
                            transition={{ ease: 'linear' }}
                          />
                        </svg>

                        {/* Numeric centered countdown */}
                        <div className="flex flex-col items-center justify-center text-center mt-1">
                          <span className="text-3xl font-mono font-bold tracking-tight text-white">
                            {Math.ceil(timeLeft / 1000)}s
                          </span>
                          <span className="text-[9px] font-mono text-teal-400 uppercase tracking-widest">
                            HOLD TIMER
                          </span>
                        </div>
                      </div>

                      <div className="text-center">
                        <h4 className="text-xs text-slate-400 font-medium">SECURED TRANSACTION LOCK</h4>
                        <span className="text-[10px] font-mono text-slate-600 mt-1 block">
                          LOCK_ID: {activeReservation.id}
                        </span>
                      </div>
                    </div>

                    {/* Receipt Details and metrics */}
                    <div className="bg-slate-900/60 rounded-xl p-4 border border-slate-800 space-y-4">
                      
                      <div className="border-b border-slate-800/80 pb-3 space-y-2">
                        <div className="text-xs text-slate-500 font-mono uppercase">Item / Asset:</div>
                        <div className="text-sm font-semibold text-slate-200">
                          {activeReservation.productName}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4 text-xs font-mono">
                        <div>
                          <div className="text-slate-500 text-[10px] uppercase">Warehouse Source:</div>
                          <div className="text-slate-300 font-medium mt-0.5">{activeReservation.warehouseName}</div>
                        </div>
                        <div>
                          <div className="text-slate-500 text-[10px] uppercase">Allocated Units:</div>
                          <div className="text-slate-300 font-medium mt-0.5">{activeReservation.quantity} units</div>
                        </div>
                      </div>

                      {lastUsedIdempotencyKey && idempotencyPlayground && (
                        <div className="pt-2 border-t border-slate-800/50">
                          <div className="text-slate-500 text-[9px] font-mono uppercase">Applied Idempotency-Key:</div>
                          <div className="text-teal-400 text-xs font-mono truncate mt-0.5 bg-slate-950 p-1 rounded border border-slate-800/50">
                            {lastUsedIdempotencyKey}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Submit Confirmation error */}
                    {confirmError && (
                      <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-lg text-[11px] text-rose-300 flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>{confirmError}</span>
                      </div>
                    )}

                    {/* Interactive triggers */}
                    <div className="flex flex-col gap-2 pt-2">
                      <button
                        id="confirm_purchase_btn"
                        onClick={handleConfirm}
                        className="w-full py-2.5 bg-teal-500 hover:bg-teal-400 text-slate-950 rounded-lg text-xs font-semibold tracking-wide active:scale-95 transition cursor-pointer flex items-center justify-center space-x-2 shadow-lg shadow-teal-500/10"
                      >
                        <CheckCircle className="h-4 w-4" />
                        <span>CONFIRM PURCHASE</span>
                      </button>

                      <button
                        id="cancel_reservation_btn"
                        onClick={handleRelease}
                        className="w-full py-2 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white rounded-lg text-xs font-medium border border-slate-800 transition cursor-pointer"
                      >
                        Cancel Hold & Release Stock
                      </button>
                    </div>

                    <p className="text-[10px] text-slate-500 text-center leading-relaxed font-mono">
                      Once confirmed, the hold transitions to full invoice. Expiry triggers automatic inventory return.
                    </p>
                  </motion.div>
                )}

                {/* STATE C: Confirmed Purchase screen */}
                {confirmSuccess && (
                  <motion.div
                    key="state-success"
                    initial={{ scale: 0.95, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="py-6 text-center space-y-5"
                  >
                    <div className="h-16 w-16 bg-teal-500/10 rounded-full border border-teal-500/40 mx-auto flex items-center justify-center text-teal-400">
                      <CheckCircle className="h-8 w-8 animate-bounce" />
                    </div>
                    
                    <div className="space-y-1">
                      <h4 className="text-sm font-semibold text-white uppercase tracking-wider">Stock Transfer Complete!</h4>
                      <p className="text-xs text-teal-300">HTTP 200 SUCCESSFUL WRITE</p>
                    </div>

                    <p className="text-xs text-slate-400 leading-relaxed max-w-[270px] mx-auto">
                      Your payment succeeded! The selected units are permanently committed, ledger records have settled, and the active warehouse stocks are now depleted.
                    </p>

                    <button
                      onClick={() => setConfirmSuccess(false)}
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 rounded-lg text-xs font-medium cursor-pointer transition font-mono mx-auto block"
                    >
                      Clear Checkout Receipt
                    </button>
                  </motion.div>
                )}

                {/* STATE D: Expiry alert screen */}
                {expiredAlert && (
                  <motion.div
                    key="state-expired"
                    initial={{ scale: 0.95, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="py-6 text-center space-y-5"
                  >
                    <div className="h-16 w-16 bg-rose-500/10 rounded-full border border-rose-500/40 mx-auto flex items-center justify-center text-rose-400">
                      <Clock className="h-8 w-8 text-rose-400" />
                    </div>
                    
                    <div className="space-y-1">
                      <h4 className="text-sm font-semibold text-white uppercase tracking-wider">Stock Lock Expired (HTTP 410)</h4>
                      <p className="text-xs text-slate-500">Hold limit exceeded. Lazy clearance settled.</p>
                    </div>

                    <p className="text-xs text-slate-400 leading-relaxed max-w-[270px] mx-auto">
                      Payment period elapsed before invoice settlement. The reserved stock units have been released and returned to public availability.
                    </p>

                    <button
                      onClick={() => setExpiredAlert(false)}
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 rounded-lg text-xs font-medium cursor-pointer transition font-mono mx-auto block"
                    >
                      Dismiss Notification
                    </button>
                  </motion.div>
                )}

              </AnimatePresence>

            </div>

          </div>

        </section>

      </main>

      {/* Terminal Telemetry / API Logs Console (Full Width Bottom) */}
      <footer className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-12">
        <div className="bg-slate-950 rounded-xl border border-slate-800 overflow-hidden">
          
          <div className="bg-slate-950 px-4 py-3 border-b border-slate-900 flex items-center justify-between">
            <div className="flex items-center space-x-2 text-slate-300">
              <Terminal className="h-4 w-4 text-teal-400" />
              <span className="text-xs font-mono font-semibold tracking-wide uppercase">System Logistics & SQL Terminal Ledger</span>
            </div>
            
            <button
              onClick={() => {
                setLogs([]);
                addLog('SYSTEM', 'Log cleared', 'System telemetry wiped.', null, 'RESET', 'info');
              }}
              className="text-slate-500 hover:text-slate-300 text-[10px] uppercase font-mono tracking-wider hover:underline transition"
            >
              Clear Logs
            </button>
          </div>

          <div className="p-4 bg-slate-950 font-mono text-[11px] h-56 overflow-y-auto space-y-2 select-text">
            {logs.length === 0 ? (
              <p className="text-slate-600 text-xs italic">Awaiting API traffic telemetry...</p>
            ) : (
              logs.map((log) => (
                <div
                  key={log.id}
                  className={`flex flex-col md:flex-row items-start md:items-center justify-between border-b border-slate-900/40 pb-1.5 space-y-1 md:space-y-0 ${
                    log.type === 'error'
                      ? 'text-rose-400'
                      : log.type === 'warning'
                      ? 'text-amber-400'
                      : log.type === 'info'
                      ? 'text-cyan-400'
                      : 'text-slate-300'
                  }`}
                >
                  <div className="flex items-start md:items-center space-x-2.5 flex-grow pr-4 truncate">
                    <span className="text-[10px] text-slate-500 shrink-0 select-none">[{log.timestamp}]</span>
                    
                    <span className={`px-1 rounded text-[9px] font-bold select-none uppercase shrink-0 ${
                      log.method === 'GET'
                        ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                        : log.method === 'POST'
                        ? 'bg-teal-500/10 text-teal-400 border border-teal-500/20'
                        : 'bg-slate-800 text-slate-400'
                    }`}>
                      {log.method}
                    </span>

                    <span className="text-slate-200 truncate select-all">{log.endpoint}</span>
                    
                    <span className="text-[10px] text-slate-500 hidden md:inline shrink-0">
                      body: <span className="text-slate-400 select-all">{log.payload}</span>
                    </span>

                    {log.headerKey && (
                      <span className="text-[10px] text-teal-500/80 hidden md:inline shrink-0 font-bold">
                        [IDEM-KEY: {log.headerKey.substring(0, 10)}...]
                      </span>
                    )}
                  </div>

                  <div className="flex items-center space-x-2 shrink-0 self-end md:self-auto font-bold">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                      log.type === 'success'
                        ? 'bg-teal-500/10 text-teal-400 border border-teal-500/20'
                        : log.type === 'error'
                        ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                        : 'bg-slate-800 text-slate-400'
                    }`}>
                      {log.status}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="bg-slate-950 px-4 py-2 border-t border-slate-900 flex items-center justify-between text-[10px] text-slate-500 font-mono">
            <span>SQL Engine: Atomic Locks Enabled</span>
            <span>Local DB File: database_local.json</span>
          </div>

        </div>
      </footer>

    </div>
  );
}
