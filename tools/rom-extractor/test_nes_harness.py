"""Hand-written synthetic CPU/bus fixtures; no commercial program inputs."""

import unittest

from nes_harness import B, C, D, I, N, U, V, Z, CPU6502, HarnessError, Mapper19, OPCODES


def core(program=(), entry=0x200, *, decimal=True):
    bus = Mapper19(bytes(8192))
    bus.ram[entry:entry + len(program)] = bytes(program)
    return CPU6502(bus, decimal=decimal), bus


class MapperTests(unittest.TestCase):
    def test_bank_mirrors_masks_and_fixed_last(self):
        bus = Mapper19(b''.join(bytes([i]) * 8192 for i in range(32)))
        bus[0xe013], bus[0xeffe], bus[0xf001] = 0xc5, 0x3f, 0x21
        self.assertEqual([bus[a] for a in (0x8000, 0x9fff, 0xa000, 0xbfff, 0xc000, 0xdfff, 0xe000, 0xffff)],
                         [5, 5, 31, 31, 1, 1, 31, 31])
        bus[0x8000] = 42
        self.assertEqual(bus[0x8000], 5)
        bus[0x1802] = 31
        self.assertEqual([bus[a] for a in (2, 0x802, 0x1002)], [31] * 3)
        with self.assertRaises(ValueError):
            Mapper19(bytes(3 * 8192))

    def test_wram_quarter_locks_and_hooks(self):
        _, bus = core()
        addresses = (0x6000, 0x6800, 0x7000, 0x7800)
        for control, expected in [(0, [0] * 4), (0x20, [0] * 4), (0x45, [0, 9, 0, 9]), (0x40, [9] * 4)]:
            bus[0xf932] = control
            for address in addresses:
                bus[address] = 9
            self.assertEqual([bus[a] for a in addresses], expected)
        seen = []
        bus.io_reads[0x2002] = lambda: 0x80
        bus.io_writes[0x4800] = seen.append
        self.assertEqual(bus[0x2002], 0x80)
        bus[0x4800] = 0x123
        self.assertEqual(seen, [0x23])


class CPU6502Tests(unittest.TestCase):
    def test_legal_opcodes_decode_and_execute(self):
        self.assertEqual(len(OPCODES), 151)
        self.assertEqual(len({op for op, *_ in OPCODES.values()}), 56)
        for opcode, (_, _, clocks, _) in OPCODES.items():
            with self.subTest(opcode=opcode):
                cpu, _ = core([opcode, 0, 0])
                cpu.pc = 0x200
                cpu.step()
                self.assertGreaterEqual(cpu.cycles, clocks)
        cpu, _ = core([0x02])
        with self.assertRaisesRegex(HarnessError, 'unsupported opcode'):
            cpu.call(0x200)

    def test_jsr_return_flags_word_stack_and_hook(self):
        # JSR $0210; CLC; ADC #1; STA $80; RTS. Hook supplies LDA #$7f.
        cpu, bus = core([0x20, 0x10, 0x02, 0x18, 0x69, 1, 0x85, 0x80, 0x60])
        stack = []
        def hook(c):
            stack.append((bus[0x1fb], bus[0x1fa]))
            c.a = 0x7f
            c.rts()
        result = cpu.call(0x200, hooks={0x210: hook})
        self.assertEqual((result.reason, result.steps, result.cycles), ('rts', 6, 25))
        self.assertEqual((stack, cpu.sp, bus[0x80], cpu.p & (N | V | Z | C)), ([(2, 2)], 0xfd, 0x80, N | V))

    def test_jsr_reads_high_operand_after_overlapping_stack_push(self):
        cpu, bus = core([0x20, 0x2a, 0x05], entry=0x1fa)
        cpu.pc, cpu.sp = 0x1fa, 0xfc
        cpu.step()
        self.assertEqual((cpu.pc, cpu.sp, bus[0x1fc], bus[0x1fb], cpu.cycles), (0x012a, 0xfa, 1, 0xfc, 6))

    def test_trap_bounds_and_fake_return(self):
        cpu, _ = core([0x4c, 0x00, 0x02])  # JMP $0200
        with self.assertRaisesRegex(HarnessError, 'step or cycle'):
            cpu.call(0x200, max_steps=3)
        with self.assertRaisesRegex(HarnessError, 'cycle budget'):
            cpu.call(0x200, max_cycles=4)
        seen = []
        def redirect(c):
            c.pc += 3
        result = cpu.call(0x200, hooks={0x200: redirect}, traps=(0x203,), trace=lambda c: seen.append(c.pc))
        self.assertEqual((result.reason, result.pc, seen), ('trap', 0x203, [0x200]))
        cpu, _ = core([0x4c, 0xff, 0x3f])
        with self.assertRaisesRegex(HarnessError, 'matching RTS'):
            cpu.call(0x200)

    def test_indirect_wrap_indexed_cycles_and_branch(self):
        # LDX #1; LDY #1; LDA ($fe,X); LDA ($ff),Y; STX $ff,Y; RTS.
        cpu, bus = core([0xa2, 1, 0xa0, 1, 0xa1, 0xfe, 0xb1, 0xff, 0x96, 0xff, 0x60])
        bus[0xff], bus[0], bus[0x300], bus[0x2ff] = 0xff, 2, 0x6c, 0x34
        self.assertEqual(cpu.call(0x200).cycles, 26)
        self.assertEqual((cpu.a, bus[0]), (0x6c, 1))
        cpu, bus = core([0x6c, 0xff, 0x03])  # JMP ($03ff) -> high from $0300
        bus[0x3ff], bus[0x300], bus[0x400], bus[0x415] = 0x15, 4, 7, 0x60
        self.assertEqual(cpu.call(0x200).cycles, 11)
        cpu, bus = core([0xd0, 0xfc], 0x2fe)  # taken backward across page
        bus[0x2fc] = 0x60
        self.assertEqual(cpu.call(0x2fe).cycles, 10)
        cpu.p |= Z
        bus[0x300] = 0x60
        self.assertEqual(cpu.call(0x2fe).cycles, 8)

    def test_alu_flags_and_decimal_mode(self):
        # SED; CLC; LDA #$50; ADC #$50; RTS. BCD carry, but NMOS N/V
        # report the pre-high-adjust value and Z follows binary, not BCD A.
        for decimal, value, flags in [(True, 0, N | V | C), (False, 0xa0, N | V)]:
            cpu, _ = core([0xf8, 0x18, 0xa9, 0x50, 0x69, 0x50, 0x60], decimal=decimal)
            cpu.call(0x200)
            self.assertEqual((cpu.a, cpu.p & (N | V | Z | C | D)), (value, flags | D))
        # SED; SEC; LDA #0; SBC #1; RTS.
        cpu, _ = core([0xf8, 0x38, 0xa9, 0, 0xe9, 1, 0x60])
        cpu.call(0x200)
        self.assertEqual((cpu.a, cpu.p & (N | V | Z | C)), (0x99, N))
        # Signed overflow on binary subtraction; compare must preserve V.
        cpu, _ = core([0x38, 0xa9, 0x80, 0xe9, 1, 0xc9, 0x7f, 0x60])
        cpu.call(0x200)
        self.assertEqual(cpu.p & (N | V | Z | C), V | Z | C)

    def test_rmw_bus_order_bit_and_transfer(self):
        # LDA #1; BIT $80; LDX #0; TXS; INC $4800.
        cpu, bus = core([0xa9, 1, 0x24, 0x80, 0xa2, 0, 0x9a, 0xee, 0, 0x48])
        bus[0x80] = 0xc0
        cpu.pc = 0x200
        cpu.step()
        cpu.step()
        self.assertEqual(cpu.p & (N | V | Z), N | V | Z)
        cpu.step()
        cpu.step()
        self.assertEqual((cpu.sp, cpu.p & (N | V | Z)), (0, V | Z))
        seen = []
        bus.io_reads[0x4800] = lambda: 0xff
        bus.io_writes[0x4800] = seen.append
        cpu.step()
        self.assertEqual((seen, cpu.p & (N | V | Z)), ([0xff, 0], V | Z))

    def test_vectors_status_and_rti(self):
        prg = bytearray(8192)
        prg[-6:] = bytes([0, 4, 0, 2, 0, 3])  # NMI, RESET, IRQ/BRK vectors
        bus = Mapper19(prg)
        bus.ram[0x200], bus.ram[0x300], bus.ram[0x400] = 0, 0x40, 0x40
        cpu = CPU6502(bus)
        cpu.reset()
        self.assertEqual((cpu.pc, cpu.cycles), (0x200, 7))
        self.assertFalse(cpu.interrupt())
        sp = cpu.sp
        cpu.p = U | D | C
        cpu.step()  # BRK skips padding byte
        self.assertEqual((cpu.pc, bus[0x100 | sp], bus[0x100 | (sp - 1)], bus[0x100 | (sp - 2)]),
                         (0x300, 2, 2, U | B | D | C))
        self.assertTrue(cpu.p & I)
        cpu.step()
        self.assertEqual((cpu.pc, cpu.p, cpu.sp), (0x202, U | D | C, sp))
        self.assertTrue(cpu.interrupt(nmi=True))
        self.assertEqual((cpu.pc, bus[0x100 | (sp - 2)]), (0x400, U | D | C))
        cpu.step()
        self.assertEqual((cpu.pc, cpu.p, cpu.sp), (0x202, U | D | C, sp))


if __name__ == '__main__':
    unittest.main()
