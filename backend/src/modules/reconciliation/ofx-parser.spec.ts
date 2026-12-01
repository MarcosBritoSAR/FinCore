import { describe, expect, it } from 'vitest';

import { OfxParseError, parseOfx, parseOfxAmount, parseOfxDate } from './ofx-parser';

const sgml = `OFXHEADER:100
DATA:OFXSGML
<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>BRL
<BANKACCTFROM><BANKID>0001<ACCTID>99887-1</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20261101000000[-3:BRT]<DTEND>20261130
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105120000[-3:BRT]<TRNAMT>-150,75<FITID>A1<NAME>PAGTO BOLETO<MEMO>ENERGIA &amp; GAS</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261106<TRNAMT>2000.00<FITID>A2<MEMO>PIX RECEBIDO</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261106<TRNAMT>2000.00<FITID>A2<MEMO>PIX RECEBIDO</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261107<TRNAMT>-9.90<MEMO>TARIFA</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>1839.35<DTASOF>20261130</LEDGERBAL>
<AVAILBAL><BALAMT>99.00</AVAILBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

describe('parseOfx', () => {
  it('parses SGML statements with Brazilian quirks', () => {
    const statement = parseOfx(sgml);
    expect(statement).toMatchObject({
      bankId: '0001',
      accountId: '99887-1',
      currency: 'BRL',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      ledgerBalance: '1839.35',
    });
    expect(statement.transactions).toHaveLength(4);
    expect(statement.transactions[0]).toEqual({
      fitId: 'A1',
      postedAt: '2026-11-05',
      amount: '-150.75',
      type: 'DEBIT',
      description: 'PAGTO BOLETO — ENERGIA & GAS',
    });
  });

  it('keeps FITIDs unique inside a file and derives stable ids when missing', () => {
    const first = parseOfx(sgml).transactions;
    const second = parseOfx(sgml).transactions;
    expect(first[1]?.fitId).toBe('A2');
    expect(first[2]?.fitId).toBe('A2#2');
    expect(first[3]?.fitId).toMatch(/^GEN-[0-9a-f]{24}$/);
    expect(first[3]?.fitId).toBe(second[3]?.fitId);
  });

  it('parses XML (OFX 2.x) statements', () => {
    const xml = `<?xml version="1.0"?><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
      <STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261201</DTPOSTED><TRNAMT>10.5</TRNAMT><FITID>X9</FITID><NAME>Depósito</NAME></STMTTRN>
      </BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    expect(parseOfx(xml).transactions).toEqual([
      { fitId: 'X9', postedAt: '2026-12-01', amount: '10.50', type: 'CREDIT', description: 'Depósito' },
    ]);
  });

  it('rejects files that are not OFX or have invalid transactions', () => {
    expect(() => parseOfx('hello')).toThrow(OfxParseError);
    expect(() => parseOfx('<OFX><STMTTRN><DTPOSTED>20261340<TRNAMT>1.00</STMTTRN></OFX>')).toThrow(OfxParseError);
    expect(() => parseOfx('<OFX><STMTTRN><DTPOSTED>20261101<TRNAMT>abc</STMTTRN></OFX>')).toThrow(OfxParseError);
  });
});

describe('OFX field parsers', () => {
  it('parses dates and rejects impossible ones', () => {
    expect(parseOfxDate('20260229')).toBeNull();
    expect(parseOfxDate('20240229101010.000[-3:BRT]')).toBe('2024-02-29');
    expect(parseOfxDate(null)).toBeNull();
  });

  it('parses amounts in several notations', () => {
    expect(parseOfxAmount('1.234,56')).toBe('1234.56');
    expect(parseOfxAmount('-1234.5')).toBe('-1234.50');
    expect(parseOfxAmount('+10')).toBe('10.00');
    expect(parseOfxAmount('0,005')).toBe('0.01');
    expect(parseOfxAmount('12a')).toBeNull();
  });
});
