"""Deterministic NMOS 6502 and the CPU-facing Mapper 19 PRG/WRAM bus.

No rendering, audio, DMA or mapper IRQ generation. CPU timings count documented
instruction cycles, not individual bus transactions (except RMW's two writes).
"""

from dataclasses import dataclass


C, Z, I, D, B, U, V, N = (1 << i for i in range(8))
BANK_BYTES = 0x2000


class HarnessError(RuntimeError):
    pass


class Mapper19:
    """CPU memory; caller selects starting banks and controls external I/O.

    External reads default to zero, writes are ignored. Install per-address
    callbacks in io_reads/io_writes for any modeled peripherals.
    """

    def __init__(self, prg, *, banks=(0, 0, 0)):
        count, remainder = divmod(len(prg), BANK_BYTES)
        if remainder or not 1 <= count <= 64 or count & (count - 1):
            raise ValueError('Mapper 19 needs a power-of-two number of 8 KiB PRG banks (1..64)')
        if len(banks) != 3 or any(not 0 <= bank < 64 for bank in banks):
            raise ValueError('expected three initial Mapper 19 bank register values (0..63)')
        self.prg = bytes(prg)
        self.bank_mask = count - 1
        self.banks = list(banks)
        self.ram = bytearray(0x800)
        self.wram = bytearray(0x2000)
        self.wram_control = 0  # writes disabled until explicitly unlocked
        self.io_reads = {}
        self.io_writes = {}

    def __getitem__(self, address):
        if address < 0x2000:
            return self.ram[address & 0x7ff]
        if address >= 0x8000:
            window = (address - 0x8000) // BANK_BYTES
            bank = self.banks[window] & self.bank_mask if window < 3 else self.bank_mask
            return self.prg[bank * BANK_BYTES + (address & 0x1fff)]
        if address >= 0x6000:
            return self.wram[address - 0x6000]
        if address in self.io_reads:
            return self.io_reads[address]() & 0xff
        return 0

    def __setitem__(self, address, value):
        value &= 0xff
        if address < 0x2000:
            self.ram[address & 0x7ff] = value
        elif 0x6000 <= address < 0x8000:
            region = (address - 0x6000) >> 11
            if self.wram_control & 0xf0 == 0x40 and not self.wram_control & (1 << region):
                self.wram[address - 0x6000] = value
        elif 0xe000 <= address < 0xf800:
            self.banks[(address - 0xe000) >> 11] = value & 0x3f
        elif address >= 0xf800:
            self.wram_control = value
        elif address in self.io_writes:
            self.io_writes[address](value)


# opcode, addressing mode and base cycles. A '+' denotes a read page penalty.
# Only official NMOS opcodes are accepted; no undocumented aliases.
_ROWS = (
    '00 BRK imp 7;01 ORA indx 6;05 ORA zp 3;06 ASL zp 5;08 PHP imp 3;09 ORA imm 2;0A ASL acc 2;0D ORA abs 4;0E ASL abs 6',
    '10 BPL rel 2;11 ORA indy 5+;15 ORA zpx 4;16 ASL zpx 6;18 CLC imp 2;19 ORA absy 4+;1D ORA absx 4+;1E ASL absx 7',
    '20 JSR abs 6;21 AND indx 6;24 BIT zp 3;25 AND zp 3;26 ROL zp 5;28 PLP imp 4;29 AND imm 2;2A ROL acc 2;2C BIT abs 4;2D AND abs 4;2E ROL abs 6',
    '30 BMI rel 2;31 AND indy 5+;35 AND zpx 4;36 ROL zpx 6;38 SEC imp 2;39 AND absy 4+;3D AND absx 4+;3E ROL absx 7',
    '40 RTI imp 6;41 EOR indx 6;45 EOR zp 3;46 LSR zp 5;48 PHA imp 3;49 EOR imm 2;4A LSR acc 2;4C JMP abs 3;4D EOR abs 4;4E LSR abs 6',
    '50 BVC rel 2;51 EOR indy 5+;55 EOR zpx 4;56 LSR zpx 6;58 CLI imp 2;59 EOR absy 4+;5D EOR absx 4+;5E LSR absx 7',
    '60 RTS imp 6;61 ADC indx 6;65 ADC zp 3;66 ROR zp 5;68 PLA imp 4;69 ADC imm 2;6A ROR acc 2;6C JMP ind 5;6D ADC abs 4;6E ROR abs 6',
    '70 BVS rel 2;71 ADC indy 5+;75 ADC zpx 4;76 ROR zpx 6;78 SEI imp 2;79 ADC absy 4+;7D ADC absx 4+;7E ROR absx 7',
    '81 STA indx 6;84 STY zp 3;85 STA zp 3;86 STX zp 3;88 DEY imp 2;8A TXA imp 2;8C STY abs 4;8D STA abs 4;8E STX abs 4',
    '90 BCC rel 2;91 STA indy 6;94 STY zpx 4;95 STA zpx 4;96 STX zpy 4;98 TYA imp 2;99 STA absy 5;9A TXS imp 2;9D STA absx 5',
    'A0 LDY imm 2;A1 LDA indx 6;A2 LDX imm 2;A4 LDY zp 3;A5 LDA zp 3;A6 LDX zp 3;A8 TAY imp 2;A9 LDA imm 2;AA TAX imp 2;AC LDY abs 4;AD LDA abs 4;AE LDX abs 4',
    'B0 BCS rel 2;B1 LDA indy 5+;B4 LDY zpx 4;B5 LDA zpx 4;B6 LDX zpy 4;B8 CLV imp 2;B9 LDA absy 4+;BA TSX imp 2;BC LDY absx 4+;BD LDA absx 4+;BE LDX absy 4+',
    'C0 CPY imm 2;C1 CMP indx 6;C4 CPY zp 3;C5 CMP zp 3;C6 DEC zp 5;C8 INY imp 2;C9 CMP imm 2;CA DEX imp 2;CC CPY abs 4;CD CMP abs 4;CE DEC abs 6',
    'D0 BNE rel 2;D1 CMP indy 5+;D5 CMP zpx 4;D6 DEC zpx 6;D8 CLD imp 2;D9 CMP absy 4+;DD CMP absx 4+;DE DEC absx 7',
    'E0 CPX imm 2;E1 SBC indx 6;E4 CPX zp 3;E5 SBC zp 3;E6 INC zp 5;E8 INX imp 2;E9 SBC imm 2;EA NOP imp 2;EC CPX abs 4;ED SBC abs 4;EE INC abs 6',
    'F0 BEQ rel 2;F1 SBC indy 5+;F5 SBC zpx 4;F6 INC zpx 6;F8 SED imp 2;F9 SBC absy 4+;FD SBC absx 4+;FE INC absx 7',
)
OPCODES = {}
for _opcode, _op, _mode, _cycles in (item.split() for row in _ROWS for item in row.split(';')):
    OPCODES[int(_opcode, 16)] = (_op, _mode, int(_cycles.rstrip('+')), _cycles.endswith('+'))

_BRANCH = {'BPL': (N, False), 'BMI': (N, True), 'BVC': (V, False), 'BVS': (V, True),
           'BCC': (C, False), 'BCS': (C, True), 'BNE': (Z, False), 'BEQ': (Z, True)}
_FLAG = {'CLC': (C, False), 'SEC': (C, True), 'CLI': (I, False), 'SEI': (I, True),
         'CLV': (V, False), 'CLD': (D, False), 'SED': (D, True)}
_TRANSFER = {'TAX': ('a', 'x'), 'TAY': ('a', 'y'), 'TSX': ('sp', 'x'),
             'TXA': ('x', 'a'), 'TYA': ('y', 'a'), 'TXS': ('x', 'sp')}


@dataclass(frozen=True)
class RunResult:
    reason: str  # rts or trap
    pc: int
    steps: int
    cycles: int


class CPU6502:
    """Instruction-level CPU; decimal=False matches RP2A03 (D still exists)."""

    def __init__(self, bus, *, decimal=True):
        self.bus = bus
        self.decimal = decimal
        self.a = self.x = self.y = self.pc = 0
        self.p, self.sp = U | I, 0xfd
        self.cycles = 0

    def _flag(self, flag, enabled):
        self.p = self.p | flag if enabled else self.p & ~flag

    def _nz(self, value):
        value &= 0xff
        self._flag(N, value & N)
        self._flag(Z, value == 0)
        return value

    def _fetch(self):
        value = self.bus[self.pc]
        self.pc = (self.pc + 1) & 0xffff
        return value

    def _word(self, address, *, same_page=False):
        hi = ((address & 0xff00) | ((address + 1) & 0xff)) if same_page else (address + 1) & 0xffff
        return self.bus[address] | self.bus[hi] << 8

    def _address(self, mode):
        if mode in ('imp', 'acc'):
            return None, False
        lo = self._fetch()
        if mode == 'imm' or mode == 'rel':
            return lo, False  # fetched value rather than an address
        if mode in ('zp', 'zpx', 'zpy'):
            index = {'zp': 0, 'zpx': self.x, 'zpy': self.y}[mode]
            return (lo + index) & 0xff, False
        if mode == 'indx':
            return self._word((lo + self.x) & 0xff, same_page=True), False
        base = self._word(lo, same_page=True) if mode == 'indy' else lo | self._fetch() << 8
        if mode == 'ind':
            return self._word(base, same_page=True), False  # NMOS JMP ($xxff) wrap
        index = self.x if mode == 'absx' else self.y if mode in ('absy', 'indy') else 0
        address = (base + index) & 0xffff
        return address, base >> 8 != address >> 8

    def _push(self, value):
        self.bus[0x100 | self.sp] = value & 0xff
        self.sp = (self.sp - 1) & 0xff

    def _pop(self):
        self.sp = (self.sp + 1) & 0xff
        return self.bus[0x100 | self.sp]

    def _push_word(self, word):
        self._push(word >> 8)
        self._push(word)

    def _pop_word(self):
        return self._pop() | self._pop() << 8

    def rts(self):
        """Use in a pre-instruction hook to replace a peripheral-only subroutine."""
        self.pc = (self._pop_word() + 1) & 0xffff
        self.cycles += 6

    def _interrupt(self, vector, break_bit=0):
        self._push_word(self.pc)
        self._push((self.p & ~B) | U | break_bit)
        self.p |= I
        self.pc = self._word(vector)

    def reset(self):
        """Apply the NMOS reset vector and three unwritten stack decrements."""
        self.sp = (self.sp - 3) & 0xff
        self.p = (self.p & ~B) | U | I
        self.pc = self._word(0xfffc)
        self.cycles += 7

    def interrupt(self, *, nmi=False):
        """Inject an NMI or eligible IRQ at an instruction boundary."""
        if not nmi and self.p & I:
            return False
        self._interrupt(0xfffa if nmi else 0xfffe)
        self.cycles += 7
        return True

    def _add(self, value):
        a = self.a
        c = int(bool(self.p & C))
        binary = a + value + c
        if self.decimal and self.p & D:
            low = (a & 15) + (value & 15) + c
            if low >= 10:
                low = ((low + 6) & 15) | 16
            intermediate = (a & 0xf0) + (value & 0xf0) + low
            # NMOS: Z from the binary sum, N/V before the high BCD correction.
            self._flag(Z, not binary & 0xff)
            self._flag(N, intermediate & N)
            self._flag(V, ~(a ^ value) & (a ^ intermediate) & N)
            result = intermediate + (0x60 if intermediate >= 0xa0 else 0)
        else:
            self._nz(binary)
            self._flag(V, ~(a ^ value) & (a ^ binary) & N)
            result = binary
        self._flag(C, result > 0xff)
        self.a = result & 0xff

    def _subtract(self, value):
        a = self.a
        borrow = int(not self.p & C)
        binary = a - value - borrow
        self.a = self._nz(binary)
        self._flag(V, (a ^ value) & (a ^ binary) & N)
        self._flag(C, binary >= 0)
        if self.decimal and self.p & D:
            low = (a & 15) - (value & 15) - borrow
            if low < 0:
                low = ((low - 6) & 15) - 16
            result = (a & 0xf0) - (value & 0xf0) + low
            self.a = (result - (0x60 if result < 0 else 0)) & 0xff

    def step(self):
        pc = self.pc
        opcode = self._fetch()
        if opcode not in OPCODES:
            raise HarnessError(f'unsupported opcode at CPU address ${pc:04x}')
        op, mode, cycles, penalty = OPCODES[opcode]
        self.cycles += cycles
        if op == 'JSR':
            # The high operand is fetched after the stack writes. This matters
            # when an instruction executes from (a mirror of) the stack page.
            lo = self._fetch()
            self._push_word(self.pc)
            self.pc = lo | self._fetch() << 8
            return op
        address, crossed = self._address(mode)
        self.cycles += int(penalty and crossed)
        if op in _BRANCH:
            flag, sense = _BRANCH[op]
            if bool(self.p & flag) == sense:
                target = (self.pc + address - (256 if address >= 128 else 0)) & 0xffff
                self.cycles += 1 + int(target >> 8 != self.pc >> 8)
                self.pc = target
        elif op in _FLAG:
            self._flag(*_FLAG[op])
        elif op in _TRANSFER:
            source, dest = _TRANSFER[op]
            val = getattr(self, source)
            setattr(self, dest, val if dest == 'sp' else self._nz(val))
        elif op in ('INX', 'DEX', 'INY', 'DEY'):
            reg = op[-1].lower()
            setattr(self, reg, self._nz(getattr(self, reg) + (1 if op[0] == 'I' else -1)))
        elif op == 'BRK':
            self._fetch()  # padding byte is fetched; return address is PC + 2
            self._interrupt(0xfffe, B)
        elif op == 'JMP':
            self.pc = address
        elif op == 'RTS':
            self.pc = (self._pop_word() + 1) & 0xffff
        elif op in ('RTI', 'PLP'):
            self.p = (self._pop() & ~B) | U
            if op == 'RTI':
                self.pc = self._pop_word()
        elif op == 'PHA':
            self._push(self.a)
        elif op == 'PHP':
            self._push(self.p | B | U)
        elif op == 'PLA':
            self.a = self._nz(self._pop())
        elif op in ('STA', 'STX', 'STY'):
            self.bus[address] = getattr(self, op[-1].lower())
        elif op in ('ASL', 'LSR', 'ROL', 'ROR', 'INC', 'DEC'):
            value = self.a if mode == 'acc' else self.bus[address]
            carry = int(bool(self.p & C))
            if op in ('ASL', 'ROL'):
                self._flag(C, value & 0x80)
                result = (value << 1) | (carry if op == 'ROL' else 0)
            elif op in ('LSR', 'ROR'):
                self._flag(C, value & 1)
                result = (value >> 1) | (carry << 7 if op == 'ROR' else 0)
            else:
                result = value + (1 if op == 'INC' else -1)
            result = self._nz(result)
            if mode == 'acc':
                self.a = result
            else:
                self.bus[address] = value
                self.bus[address] = result
        elif op != 'NOP':
            value = address if mode == 'imm' else self.bus[address]
            if op in ('LDA', 'LDX', 'LDY'):
                setattr(self, op[-1].lower(), self._nz(value))
            elif op == 'ADC':
                self._add(value)
            elif op == 'SBC':
                self._subtract(value)
            elif op in ('CMP', 'CPX', 'CPY'):
                reg = getattr(self, 'a' if op == 'CMP' else op[-1].lower())
                self._nz(reg - value)
                self._flag(C, reg >= value)
            elif op == 'BIT':
                self.p = (self.p & ~(N | V | Z)) | (value & (N | V)) | (Z if not self.a & value else 0)
            elif op == 'AND':
                self.a = self._nz(self.a & value)
            elif op == 'EOR':
                self.a = self._nz(self.a ^ value)
            elif op == 'ORA':
                self.a = self._nz(self.a | value)
            else:
                raise AssertionError(op)
        return op

    def call(self, entry, *, hooks=None, traps=(), trace=None, max_steps=100_000,
             max_cycles=1_000_000, sentinel=0x3fff):
        """Push a synthetic JSR return frame, then run until its RTS or a trap.

        Hooks run before the addressed instruction; redirect PC (e.g. via rts)
        to consume the step without executing it. Traps stop before execution.
        Trace, if supplied, sees the CPU before each instruction/hook. Cycle
        limits are checked after each step/hook, before accepting termination.
        """
        if max_steps <= 0 or max_cycles <= 0:
            raise ValueError('execution budgets must be positive')
        if not 0 <= entry <= 0xffff or not 0 <= sentinel <= 0xffff or entry == sentinel:
            raise ValueError('invalid entry or sentinel')
        hooks, traps = hooks or {}, frozenset(traps)
        sp, start = self.sp, self.cycles
        self._push_word((sentinel - 1) & 0xffff)
        self.pc = entry
        steps, returned = 0, False
        while True:
            cycles = self.cycles - start
            if cycles > max_cycles:
                raise HarnessError('cycle budget exceeded')
            if self.pc == sentinel:
                if returned and self.sp == sp:
                    return RunResult('rts', self.pc, steps, cycles)
                raise HarnessError('sentinel reached without a matching RTS frame')
            if self.pc in traps:
                return RunResult('trap', self.pc, steps, cycles)
            if steps == max_steps or cycles == max_cycles:
                raise HarnessError('step or cycle budget exhausted')
            if trace is not None:
                trace(self)
            pc = self.pc
            if pc in hooks:
                hooks[pc](self)
            if self.pc == pc:
                returned = self.step() == 'RTS'
            else:
                # A hook can substitute a return, but jumping to the sentinel
                # without unwinding its frame is still rejected.
                returned = self.pc == sentinel and self.sp == sp
            steps += 1
