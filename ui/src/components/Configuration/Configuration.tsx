import page from '../Page.module.css';
import { nativeRules } from '../../../../backend/contracts/nativeAlerts';

const settings = JSON.stringify({ kind: 'docketeer.monitoring-rules.v1', rules: nativeRules }, null, 2);
const download = 'data:application/json;charset=utf-8,' + encodeURIComponent(settings);

export default function Configuration() {
  return <main className={page.page}>
    <h1>Monitoring configuration</h1>
    <section className={page.panel}>
    <p>The native collector evaluates these rules locally. Email delivery requires an explicit operator selection.</p>
    <table aria-label="Native alert thresholds">
      <thead><tr><th scope="col">Measurement</th><th scope="col">Alert above</th></tr></thead>
      <tbody>{Object.entries(nativeRules).map(([key, rule]) => <tr key={key}>
        <th scope="row">{rule.label}</th><td>{rule.threshold} {rule.unit}</td>
      </tr>)}</tbody>
    </table>
    <a href={download} download="docketeer-monitoring-rules.json">Export native rule definitions</a>
    </section>
  </main>;
}
