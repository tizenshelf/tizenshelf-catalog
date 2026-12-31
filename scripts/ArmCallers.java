// A script for Ghidra: writes the functions that scripts/arm-callers.js found in an ARM file back as C.
// Ghidra's own analysis stays off (-noanalysis). It reads the whole file, which took over 25 minutes
// for one of 49 MB; only the functions asked for take about one.
//   -postScript ArmCallers.java CALLERS.json OUT.json
import com.google.gson.*;
import ghidra.app.cmd.disassemble.ArmDisassembleCommand;
import ghidra.app.cmd.function.*;
import ghidra.app.decompiler.*;
import ghidra.app.script.GhidraScript;
import ghidra.app.util.parser.FunctionSignatureParser;
import ghidra.program.model.address.Address;
import ghidra.program.model.data.*;
import ghidra.program.model.listing.*;
import ghidra.program.model.mem.*;
import ghidra.program.model.symbol.SourceType;
import ghidra.util.exception.DuplicateNameException;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.*;

public class ArmCallers extends GhidraScript {
  // With its declaration, a call shows the right number of arguments, and a text as a text.
  static final String[] DECLARATIONS = {
    "int system(char *command)", "void * popen(char *command, char *mode)",
    "int execl(char *file, char *arg0, ...)", "int execlp(char *file, char *arg0, ...)",
    "int execle(char *file, char *arg0, ...)", "int execv(char *file, void *argv)",
    "int execvp(char *file, void *argv)", "int execve(char *file, void *argv, void *envp)",
    "int posix_spawn(void *pid, char *file, void *actions, void *attributes, void *argv, void *envp)",
    "int posix_spawnp(void *pid, char *file, void *actions, void *attributes, void *argv, void *envp)",
    "int fork(void)", "int vfork(void)", "void * dlopen(char *file, int mode)", "void * dlsym(void *handle, char *name)",
    "int socket(int domain, int type, int protocol)", "int connect(int fd, void *address, int size)",
    "int bind(int fd, void *address, int size)", "int inet_pton(int family, char *text, void *to)",
    "int inet_addr(char *text)", "int mprotect(void *address, int size, int protection)",
    "int memfd_create(char *name, int flags)", "int syscall(int number, ...)", "void * fopen(char *path, char *mode)",
    "int open(char *path, int flags, ...)", "int unlink(char *path)", "char * getenv(char *name)",
    "int snprintf(char *to, int size, char *format, ...)", "int sprintf(char *to, char *format, ...)",
    "char * strcpy(char *to, char *from)", "char * strcat(char *to, char *from)", "int strcmp(char *a, char *b)",
  };
  static final Set<String> NEVER_RETURN = Set.of("abort", "exit", "_exit", "__stack_chk_fail", "__cxa_throw", "__cxa_end_cleanup");
  static final int SECONDS = 300;
  static final int LONGEST_TEXT = 300;

  long lowest;

  Address at(long address) {
    return currentProgram.getImageBase().add(address - lowest);
  }

  @Override
  public void run() throws Exception {
    JsonObject in;
    try (Reader reader = new FileReader(getScriptArgs()[0])) {
      in = JsonParser.parseReader(reader).getAsJsonObject();
    }
    lowest = in.get("lowest").getAsLong();
    if (!in.get("readOnly").isJsonNull()) lock(in.getAsJsonArray("readOnly"));
    nameStubs(in.getAsJsonArray("stubs"));

    DecompInterface decompiler = new DecompInterface();
    DecompileOptions options = new DecompileOptions();
    options.grabFromProgram(currentProgram);
    options.setRespectReadOnly(true);
    decompiler.setOptions(options);
    decompiler.openProgram(currentProgram);
    JsonArray out = new JsonArray();
    for (JsonElement element : in.getAsJsonArray("callers")) {
      JsonObject caller = element.getAsJsonObject();
      Function function = functionAt(at(caller.get("at").getAsLong()), caller.get("thumb").getAsBoolean());
      DecompileResults result = function == null ? null : decompiler.decompileFunction(function, SECONDS, monitor);
      boolean read = result != null && result.getDecompiledFunction() != null;
      caller.addProperty("c", read ? withTexts(result.getDecompiledFunction().getC()) : null);
      out.add(caller);
    }
    try (Writer writer = new OutputStreamWriter(new FileOutputStream(getScriptArgs()[1]), StandardCharsets.UTF_8)) {
      new GsonBuilder().serializeNulls().create().toJson(out, writer);
    }
  }

  /** What the loader makes read-only after it filled it in cannot change: its values may stand in the C. */
  void lock(JsonArray range) throws Exception {
    Memory memory = currentProgram.getMemory();
    Address start = at(range.get(0).getAsLong());
    Address end = at(range.get(1).getAsLong());
    for (Address edge : List.of(start, end)) {
      MemoryBlock block = memory.getBlock(edge);
      if (block != null && !block.getStart().equals(edge)) memory.split(block, edge);
    }
    for (MemoryBlock block : memory.getBlocks()) {
      if (block.getStart().compareTo(start) >= 0 && block.getEnd().compareTo(end) < 0) block.setWrite(false);
    }
  }

  void nameStubs(JsonArray stubs) throws Exception {
    Map<String, FunctionDefinition> declared = new HashMap<>();
    FunctionSignatureParser parser = new FunctionSignatureParser(currentProgram.getDataTypeManager(), null);
    for (String text : DECLARATIONS) {
      FunctionDefinition declaration = parser.parse(null, text);
      declared.put(declaration.getName(), declaration);
    }
    for (JsonElement stub : stubs) {
      Address address = at(stub.getAsJsonArray().get(0).getAsLong());
      String name = stub.getAsJsonArray().get(1).getAsString();
      nameStub(functionAt(address, false), name, declared.get(name));
      // "bx pc", the entry for Thumb code.
      if (getShort(address.subtract(4)) == 0x4778) nameStub(functionAt(address.subtract(4), true), name, declared.get(name));
    }
  }

  void nameStub(Function stub, String name, FunctionDefinition declaration) throws Exception {
    if (stub == null) return;
    Function function = stub.isThunk() ? stub.getThunkedFunction(true) : stub;
    try {
      if (!function.getName().equals(name)) function.setName(name, SourceType.USER_DEFINED);
    } catch (DuplicateNameException e) {
      // One of several names of the same address, and not the one that Ghidra chose to show.
      getSymbolAt(function.getEntryPoint(), name).setPrimary();
    }
    if (NEVER_RETURN.contains(name)) function.setNoReturn(true);
    if (declaration == null) return;
    if (!function.isExternal()) {
      new ApplyFunctionSignatureCmd(function.getEntryPoint(), declaration, SourceType.USER_DEFINED).applyTo(currentProgram, monitor);
      return;
    }
    List<Variable> parameters = new ArrayList<>();
    for (ParameterDefinition one : declaration.getArguments()) {
      parameters.add(new ParameterImpl(one.getName(), one.getDataType(), currentProgram));
    }
    function.replaceParameters(parameters, Function.FunctionUpdateType.DYNAMIC_STORAGE_FORMAL_PARAMS, true, SourceType.USER_DEFINED);
    function.setReturnType(declaration.getReturnType(), SourceType.USER_DEFINED);
    function.setVarArgs(declaration.hasVarArgs());
  }

  Function functionAt(Address address, boolean thumb) {
    if (getFunctionAt(address) == null) {
      if (getInstructionAt(address) == null) new ArmDisassembleCommand(address, null, thumb).applyTo(currentProgram, monitor);
      new CreateFunctionCmd(address).applyTo(currentProgram, monitor);
    }
    return getFunctionAt(address);
  }

  /** The C with the address of a text that cannot change replaced by the text. */
  String withTexts(String c) {
    Matcher address = Pattern.compile("(?:&(?:UNK|DAT)_|(?<=[(,=] ?)0x)([0-9a-f]{5,8})\\b").matcher(c);
    return address.replaceAll(match -> {
      String text = textAt(toAddr(Long.parseLong(match.group(1), 16)));
      return Matcher.quoteReplacement(text == null ? match.group() : text);
    });
  }

  String textAt(Address address) {
    MemoryBlock block = currentProgram.getMemory().getBlock(address);
    if (block == null || block.isWrite() || !block.isInitialized()) return null;
    StringBuilder text = new StringBuilder();
    try {
      for (byte b = getByte(address); b != 0; b = getByte(address.add(text.length()))) {
        boolean printable = b >= ' ' && b < 127 || b == '\n' || b == '\t';
        if (!printable) return null;
        text.append((char) b);
        if (text.length() == LONGEST_TEXT) return new Gson().toJson(text + "...");
      }
    } catch (MemoryAccessException e) {
      return null;
    }
    return text.length() < 2 ? null : new GsonBuilder().disableHtmlEscaping().create().toJson(text.toString());
  }
}
