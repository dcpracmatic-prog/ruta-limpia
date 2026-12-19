import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

// Ajustes por empresa: cada empresa/zona configura sus parámetros.
// Autor: Arturo Salvador Balderas Hernández · ORCID 0009-0002-9090-8778

type Settings = {
  cobranza_activa: boolean;
  cobranza_niveles_max: number;
  cobranza_dias_entre_avisos: number;
  credito_dias_default: number;
  penalizacion_default: string;
  riesgo_fiscal_activo: boolean;
  gasto_tolerancia_pct: number;
  cadena_frio_activa: boolean;
  temp_min_default: number | null;
  temp_max_default: number | null;
  sellado_activo: boolean;
  extraccion_ia_activa: boolean;
  validar_operador: boolean;
  moneda: string;
  zona_horaria: string;
};

export function WorkspaceSettingsPanel({ workspaceId, workspaceName }: { workspaceId: string; workspaceName: string }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    setSettings(null);
    setMessage('');
    void supabase
      .rpc('get_my_workspace_settings', { p_workspace_id: workspaceId })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setMessage('No pudimos cargar los ajustes de esta empresa.');
        else setSettings({ cobranza_activa: false, cobranza_niveles_max: 0, cobranza_dias_entre_avisos: 0, credito_dias_default: 0, penalizacion_default: '', riesgo_fiscal_activo: false, gasto_tolerancia_pct: 0, cadena_frio_activa: false, temp_min_default: null, temp_max_default: null, sellado_activo: false, extraccion_ia_activa: false, validar_operador: false, moneda: '', zona_horaria: '', ...(data as Partial<Settings>) });
      });
    return () => { alive = false; };
  }, [workspaceId]);

  if (!settings) {
    return (
      <div className="settings-panel">
        <div className="settings-toolbar">
          <div>
            <h2>Ajustes de {workspaceName}</h2>
            <p>{message || 'Cargando ajustes de tu empresa…'}</p>
          </div>
        </div>
      </div>
    );
  }

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSettings((current) => (current ? { ...current, [key]: value } : current));

  const save = async () => {
    setSaving(true);
    setMessage('');
    const { data, error } = await supabase.rpc('update_workspace_settings', {
      p_workspace_id: workspaceId,
      p_patch: settings,
    });
    setSaving(false);
    if (error) {
      setMessage('No se guardó: solo owner/admin pueden cambiar ajustes, y los valores deben estar en rango.');
    } else {
      setSettings(data as Settings);
      setMessage('Ajustes guardados para tu empresa.');
    }
  };

  const check = (label: string, key: keyof Settings) => (
    <label>
      {label}
      <select
        value={settings[key] ? 'si' : 'no'}
        onChange={(e) => set(key, (e.target.value === 'si') as Settings[typeof key])}
      >
        <option value="si">Activado</option>
        <option value="no">Desactivado</option>
      </select>
    </label>
  );

  const num = (label: string, key: keyof Settings, min: number, max: number) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={Number(settings[key] ?? 0)}
        onChange={(e) => set(key, Number(e.target.value) as Settings[typeof key])}
      />
    </label>
  );

  return (
    <div className="settings-panel">
      <div className="settings-toolbar">
        <div>
          <h2>Ajustes de {workspaceName}</h2>
          <p>Tú pones estos parámetros; nada viene preconfigurado. Solo owner/admin pueden cambiarlos.</p>
        </div>
      </div>
      <form
        className="settings-form"
        onSubmit={(e) => { e.preventDefault(); void save(); }}
      >
        <div className="settings-form-grid">
          {check('Cobranza automática', 'cobranza_activa')}
          {num('Avisos máximos de cobranza (1-3)', 'cobranza_niveles_max', 1, 3)}
          {num('Días entre avisos', 'cobranza_dias_entre_avisos', 0, 60)}
          {num('Días de crédito por defecto', 'credito_dias_default', 0, 365)}
          {check('Alertas de riesgo fiscal', 'riesgo_fiscal_activo')}
          {num('Tolerancia de gasto sobre presupuesto %', 'gasto_tolerancia_pct', 0, 100)}
          {check('Alertas de cadena de frío', 'cadena_frio_activa')}
          {check('Sellado criptográfico de evidencias', 'sellado_activo')}
          {check('Extracción IA de documentos', 'extraccion_ia_activa')}
          {check('Validar teléfono del operador', 'validar_operador')}
          <label>
            Temperatura mínima por defecto °C
            <input
              type="number"
              step="0.1"
              value={settings.temp_min_default ?? ''}
              onChange={(e) => set('temp_min_default', e.target.value === '' ? null : Number(e.target.value))}
            />
          </label>
          <label>
            Temperatura máxima por defecto °C
            <input
              type="number"
              step="0.1"
              value={settings.temp_max_default ?? ''}
              onChange={(e) => set('temp_max_default', e.target.value === '' ? null : Number(e.target.value))}
            />
          </label>
          <label>
            Moneda
            <input value={settings.moneda} onChange={(e) => set('moneda', e.target.value)} />
          </label>
          <label>
            Zona horaria
            <input value={settings.zona_horaria} onChange={(e) => set('zona_horaria', e.target.value)} />
          </label>
        </div>
        <label>
          Cláusula de penalización por mora (texto de tu contrato)
          <input
            value={settings.penalizacion_default}
            onChange={(e) => set('penalizacion_default', e.target.value)}
            placeholder="Ej. 2% mensual sobre saldo vencido"
          />
        </label>
        {message && <p role="status">{message}</p>}
        <button className="primary-button" type="submit" disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar ajustes de mi empresa'}
        </button>
      </form>
    </div>
  );
}
