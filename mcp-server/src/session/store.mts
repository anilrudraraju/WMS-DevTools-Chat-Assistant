export function createInMemorySessionStore(limit = 20) {
  const messagesByWorkspace = new Map<string, unknown[]>();

  return {
    get(workspaceKey: string) {
      return messagesByWorkspace.get(workspaceKey) ?? [];
    },
    append(workspaceKey: string, message: unknown) {
      const messages = [...(messagesByWorkspace.get(workspaceKey) ?? []), message].slice(-limit);
      messagesByWorkspace.set(workspaceKey, messages);
      return messages;
    },
    clear(workspaceKey: string) {
      messagesByWorkspace.delete(workspaceKey);
    }
  };
}
