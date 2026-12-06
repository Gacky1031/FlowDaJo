export interface WorkflowChoice {
  value: string;
  label: string;
  detail?: string;
}
export function chooseWorkflow(title: string, choices: WorkflowChoice[]): Promise<string | null> {
  return new Promise(resolve => {
    const dialog = document.createElement("dialog");
    dialog.className = "axis-dialog workflow-dialog";
    dialog.setAttribute("aria-label", title);
    const heading = document.createElement("h2");
    heading.textContent = title;
    dialog.append(heading);
    const finish = (value: string | null) => { dialog.close(); dialog.remove(); resolve(value); };
    for (const { value, label, detail } of choices) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "workflow-choice";
      const name = document.createElement("strong");
      name.textContent = label;
      button.append(name);
      if (detail) {
        const description = document.createElement("small");
        description.textContent = detail;
        button.append(description);
      }
      button.onclick = () => finish(value);
      dialog.append(button);
    }
    const cancel = document.createElement("button");
    cancel.textContent = "キャンセル";
    cancel.onclick = () => finish(null);
    dialog.append(cancel);
    dialog.oncancel = event => { event.preventDefault(); finish(null); };
    document.body.append(dialog);
    dialog.showModal();
  });
}
